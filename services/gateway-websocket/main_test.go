package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"reflect"
	"sync"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

type recordingProducer chan string

func (p recordingProducer) SendMessage(ctx context.Context, msg string) error {
	select {
	case p <- msg:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func testGateway(t *testing.T, producer recordingProducer) string {
	t.Helper()
	server := httptest.NewServer(routes(newHub(), producer, []string{"http://localhost:5173", "https://chat.example.com"}))
	t.Cleanup(server.Close)
	resp, err := server.Client().Get(server.URL + "/health")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("health status = %d", resp.StatusCode)
	}
	return "ws" + server.URL[4:] + "/ws"
}

func dial(t *testing.T, url string) *websocket.Conn {
	t.Helper()
	conn, _, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	return conn
}

func send(t *testing.T, conn *websocket.Conn, msg IncomingMessage) {
	t.Helper()
	conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
	if err := conn.WriteJSON(msg); err != nil {
		t.Fatal(err)
	}
}

func readUntil(t *testing.T, conn *websocket.Conn, match func(OutgoingMessage) bool) OutgoingMessage {
	t.Helper()
	conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	for {
		var msg OutgoingMessage
		if err := conn.ReadJSON(&msg); err != nil {
			t.Fatalf("waiting for WebSocket event: %v", err)
		}
		if match(msg) {
			return msg
		}
	}
}

func setName(t *testing.T, conn *websocket.Conn, name string) {
	t.Helper()
	send(t, conn, IncomingMessage{Type: "SET_NAME", Name: name})
	readUntil(t, conn, func(msg OutgoingMessage) bool { return msg.Type == "NAME_ACCEPTED" })
}

func waitForUsers(t *testing.T, conn *websocket.Conn, users ...string) {
	t.Helper()
	readUntil(t, conn, func(msg OutgoingMessage) bool {
		return msg.Type == "USER_LIST" && reflect.DeepEqual(msg.Users, users)
	})
}

func TestMessagingPresenceAndReconnect(t *testing.T) {
	published := make(recordingProducer, 4)
	url := testGateway(t, published)
	alice, bob := dial(t, url), dial(t, url)

	setName(t, alice, "Alice")
	waitForUsers(t, alice, "Alice")
	setName(t, bob, "Bob")
	waitForUsers(t, bob, "Alice", "Bob")
	waitForUsers(t, alice, "Alice", "Bob")

	send(t, bob, IncomingMessage{Type: "TYPING_START"})
	readUntil(t, alice, func(msg OutgoingMessage) bool {
		return msg.Type == "TYPING" && reflect.DeepEqual(msg.Typing, []string{"Bob"})
	})

	for _, exchange := range []struct {
		sender *websocket.Conn
		user   string
		text   string
	}{
		{alice, "Alice", "Hello, Bob"},
		{bob, "Bob", "Hello, Alice"},
	} {
		send(t, exchange.sender, IncomingMessage{Type: "MESSAGE", Text: exchange.text})
		var broadcast *ChatMessage
		for _, client := range []*websocket.Conn{alice, bob} {
			msg := readUntil(t, client, func(msg OutgoingMessage) bool { return msg.Type == "MESSAGE" })
			if msg.Message == nil || msg.Message.ID == "" || msg.Message.User != exchange.user || msg.Message.Text != exchange.text {
				t.Fatalf("wrong broadcast: %+v", msg.Message)
			}
			if broadcast != nil && *broadcast != *msg.Message {
				t.Fatal("clients received different messages")
			}
			broadcast = msg.Message
		}
		select {
		case raw := <-published:
			var stored ChatMessage
			if err := json.Unmarshal([]byte(raw), &stored); err != nil || stored != *broadcast {
				t.Fatalf("published %q, want %+v (decode error: %v)", raw, broadcast, err)
			}
		case <-time.After(3 * time.Second):
			t.Fatal("message was never published")
		}
	}

	bob.Close()
	waitForUsers(t, alice, "Alice")
	readUntil(t, alice, func(msg OutgoingMessage) bool {
		return msg.Type == "TYPING" && len(msg.Typing) == 0
	})
	send(t, alice, IncomingMessage{Type: "MESSAGE", Text: "Sent while Bob was offline"})
	missed := readUntil(t, alice, func(msg OutgoingMessage) bool { return msg.Type == "MESSAGE" })
	bob = dial(t, url)
	send(t, bob, IncomingMessage{Type: "SET_NAME", Name: "Bob", Resume: true})
	readUntil(t, bob, func(msg OutgoingMessage) bool { return msg.Type == "NAME_ACCEPTED" })
	replay := readUntil(t, bob, func(msg OutgoingMessage) bool { return msg.Type == "HISTORY" })
	if len(replay.History) != 3 || replay.History[2] != *missed.Message {
		t.Fatalf("reconnect did not replay the missed message: %+v", replay.History)
	}
	waitForUsers(t, alice, "Alice", "Bob")

	duplicate := dial(t, url)
	send(t, duplicate, IncomingMessage{Type: "SET_NAME", Name: " Bob "})
	rejected := readUntil(t, duplicate, func(msg OutgoingMessage) bool { return msg.Type == "NAME_REJECTED" })
	if rejected.Reason != "Name taken" {
		t.Fatalf("unexpected rejection: %s", rejected.Reason)
	}
}

func TestConcurrentChurnAndBroadcast(t *testing.T) {
	hub := newHub()
	var group sync.WaitGroup
	for n := range 12 {
		group.Add(1)
		go func() {
			defer group.Done()
			for i := range 40 {
				c := newClient()
				hub.register(c)
				hub.setName(c, fmt.Sprintf("Client-%d-%d", n, i), false)
				hub.setTyping(c, true)
				hub.message(c, "Test")
				hub.unregister(c)
				hub.unregister(c)
			}
		}()
	}
	group.Wait()

	if len(hub.clients)+len(hub.names)+len(hub.typing) != 0 {
		t.Fatal("membership or typing leaked after disconnect")
	}
}

func TestSlowClientEvictionUpdatesPresence(t *testing.T) {
	hub := newHub()
	slow, fast := newClient(), newClient()
	hub.register(slow)
	hub.setName(slow, "Slow", false)
	hub.setTyping(slow, true)
	hub.register(fast)
	hub.setName(fast, "Fast", false)
	for len(fast.send) > 0 {
		<-fast.send
	}
	for len(slow.send) < cap(slow.send) {
		slow.send <- OutgoingMessage{}
	}

	hub.message(fast, "Still here")
	select {
	case <-slow.done:
	default:
		t.Fatal("slow client was not disconnected")
	}
	hub.unregister(slow)
	if len(fast.send) != 3 {
		t.Fatalf("got %d events, want message, users and typing", len(fast.send))
	}
	msg, users, typing := <-fast.send, <-fast.send, <-fast.send
	if msg.Type != "MESSAGE" || users.Type != "USER_LIST" || !reflect.DeepEqual(users.Users, []string{"Fast"}) ||
		typing.Type != "TYPING" || len(typing.Typing) != 0 {
		t.Fatalf("unexpected fast client events: %+v, %+v, %+v", msg, users, typing)
	}

	reconnected := newClient()
	hub.register(reconnected)
	hub.setName(reconnected, "Slow", false)
	select {
	case event := <-reconnected.send:
		if event.Type != "NAME_ACCEPTED" {
			t.Fatalf("expected name to become available, got %+v", event)
		}
	default:
		t.Fatal("no result for name registration")
	}
}

func TestOriginPolicy(t *testing.T) {
	url := testGateway(t, make(recordingProducer, 1))
	for _, tc := range []struct {
		name   string
		origin string
		status int
	}{
		{"local", "http://localhost:5173", http.StatusSwitchingProtocols},
		{"deployed", "https://chat.example.com", http.StatusSwitchingProtocols},
		{"CLI", "", http.StatusSwitchingProtocols},
		{"untrusted", "https://untrusted.example", http.StatusForbidden},
		{"opaque", "null", http.StatusForbidden},
		{"lookalike", "https://chat.example.com.untrusted.example", http.StatusForbidden},
	} {
		t.Run(tc.name, func(t *testing.T) {
			header := make(http.Header)
			if tc.origin != "" {
				header.Set("Origin", tc.origin)
			}
			conn, resp, err := websocket.DefaultDialer.Dial(url, header)
			if conn != nil {
				defer conn.Close()
			}
			if resp != nil {
				defer resp.Body.Close()
			}
			if resp == nil || resp.StatusCode != tc.status {
				t.Fatalf("got response %+v and error %v, want %d", resp, err, tc.status)
			}
		})
	}
}

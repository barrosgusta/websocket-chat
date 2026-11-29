package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/barrosgusta/chatapp/services/gateway-websocket/sqs"
	"github.com/gorilla/websocket"
)

const (
	writeWait = 5 * time.Second
	pongWait  = 60 * time.Second
	pingEvery = 45 * time.Second
)

func routes(hub *Hub, producer sqs.Producer, origins []string) http.Handler {
	upgrader := websocket.Upgrader{
		HandshakeTimeout: writeWait,
		CheckOrigin: func(r *http.Request) bool {
			values := r.Header.Values("Origin")
			return len(values) == 0 || (len(values) == 1 && slices.Contains(origins, values[0]))
		},
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	mux.HandleFunc("GET /ws", func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return // The upgrader wrote the HTTP error.
		}
		client := newClient()
		hub.register(client)
		go writePump(hub, client, conn)
		readPump(hub, client, conn, producer)
	})
	return mux
}

func writePump(hub *Hub, c *Client, conn *websocket.Conn) {
	defer hub.unregister(c)
	defer conn.Close()
	ticker := time.NewTicker(pingEvery)
	defer ticker.Stop()

	for {
		// Give removal priority over any queued writes.
		select {
		case <-c.done:
			return
		default:
		}
		select {
		case <-c.done:
			return
		case msg := <-c.send:
			if err := conn.SetWriteDeadline(time.Now().Add(writeWait)); err != nil {
				return
			}
			if err := conn.WriteJSON(msg); err != nil {
				return
			}
		case <-ticker.C:
			if err := conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(writeWait)); err != nil {
				return
			}
		}
	}
}

func readPump(hub *Hub, c *Client, conn *websocket.Conn, producer sqs.Producer) {
	defer hub.unregister(c)
	defer conn.Close()
	conn.SetReadLimit(4096)
	if err := conn.SetReadDeadline(time.Now().Add(pongWait)); err != nil {
		return
	}
	conn.SetPongHandler(func(string) error {
		return conn.SetReadDeadline(time.Now().Add(pongWait))
	})

	for {
		var in IncomingMessage
		if err := conn.ReadJSON(&in); err != nil {
			return
		}
		switch in.Type {
		case "SET_NAME":
			hub.setName(c, in.Name, in.Resume)
		case "LEAVE":
			return
		case "MESSAGE":
			if msg := hub.message(c, in.Text); msg != nil {
				publish(producer, msg)
			}
		case "TYPING_START":
			hub.setTyping(c, true)
		case "TYPING_STOP":
			hub.setTyping(c, false)
		}
	}
}

func publish(producer sqs.Producer, msg *ChatMessage) {
	body, err := json.Marshal(msg)
	if err != nil {
		log.Printf("encode message %s: %v", msg.ID, err)
		return
	}
	// Bound work per connection. A slow storage request pauses only this sender.
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := producer.SendMessage(ctx, string(body)); err != nil {
		log.Printf("publish message %s: %v", msg.ID, err)
	}
}

func main() {
	mode := os.Getenv("CHAT_MODE")
	addr := os.Getenv("LISTEN_ADDR")
	var producer sqs.Producer

	allowed := os.Getenv("CHAT_ALLOWED_ORIGINS")
	switch mode {
	case "local":
		if addr == "" {
			addr = "127.0.0.1:8080"
		}
		if allowed == "" {
			allowed = "http://localhost:5173,http://127.0.0.1:5173"
		}
		producer = newLocalProducer()
	case "", "aws":
		if addr == "" {
			addr = ":8080"
		}
		producer = sqs.NewSQSProducer(context.Background())
	default:
		log.Fatalf("invalid CHAT_MODE %q (expected local or aws)", mode)
	}

	var origins []string
	for _, origin := range strings.Split(allowed, ",") {
		origin = strings.TrimSpace(origin)
		if strings.HasPrefix(origin, "https://") || strings.HasPrefix(origin, "http://") {
			origins = append(origins, origin)
		}
	}
	if len(origins) == 0 {
		log.Fatal("CHAT_ALLOWED_ORIGINS must list at least one browser origin")
	}

	server := &http.Server{Addr: addr, Handler: routes(newHub(), producer, origins), ReadHeaderTimeout: writeWait}
	log.Printf("WebSocket gateway listening on %s", addr)
	log.Fatal(server.ListenAndServe())
}

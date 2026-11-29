package main

import (
	"crypto/rand"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type Client struct {
	send chan OutgoingMessage
	done chan struct{}
}

const replayLimit = 50

func newClient() *Client {
	return &Client{send: make(chan OutgoingMessage, 32), done: make(chan struct{})}
}

// The mutex owns membership, names, typing and every send to a client's queue.
// Socket writes and persistence happen outside it.
type Hub struct {
	mu      sync.Mutex
	clients map[*Client]string
	names   map[string]struct{}
	typing  map[string]struct{}
	history []ChatMessage
}

func newHub() *Hub {
	return &Hub{
		clients: make(map[*Client]string),
		names:   make(map[string]struct{}),
		typing:  make(map[string]struct{}),
	}
}

func (h *Hub) register(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.clients[c] = ""
}

func (h *Hub) unregister(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.removeLocked(c) {
		h.publishPresenceLocked()
	}
}

// removeLocked reports whether a visible member left. Closing done wakes the
// writer even if its send queue is full.
func (h *Hub) removeLocked(c *Client) bool {
	name, exists := h.clients[c]
	if !exists {
		return false
	}
	delete(h.clients, c)
	delete(h.names, name)
	delete(h.typing, name)
	close(c.done)
	return name != ""
}

func (h *Hub) setName(c *Client, name string, resume bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	current, connected := h.clients[c]
	if !connected {
		return
	}

	name = strings.TrimSpace(name)
	var reason string
	switch {
	case name == "" || utf8.RuneCountInString(name) > 20:
		reason = "Enter a display name of 1–20 characters."
	case current != "" && current != name:
		reason = "This connection already has a display name."
	case current == "":
		if _, taken := h.names[name]; taken {
			reason = "Name taken"
		}
	}

	if reason != "" {
		if h.enqueueLocked(c, OutgoingMessage{Type: "NAME_REJECTED", Reason: reason}) {
			h.publishPresenceLocked()
		}
		return
	}

	h.clients[c] = name
	h.names[name] = struct{}{}
	h.enqueueLocked(c, OutgoingMessage{Type: "NAME_ACCEPTED"})
	// Queue the snapshot under the same lock as live messages so there is no
	// gap between replay and resuming the broadcast.
	if current == "" && resume && len(h.history) > 0 {
		h.enqueueLocked(c, OutgoingMessage{Type: "HISTORY", History: slices.Clone(h.history)})
	}
	h.publishPresenceLocked()
}

func (h *Hub) message(c *Client, text string) *ChatMessage {
	h.mu.Lock()
	defer h.mu.Unlock()
	name := h.clients[c]
	text = strings.TrimSpace(text)
	if name == "" || text == "" || utf8.RuneCountInString(text) > 256 {
		return nil
	}

	msg := &ChatMessage{
		ID: rand.Text(), User: name, Text: text,
		Timestamp: time.Now().UTC().Format(time.RFC3339Nano),
	}
	if len(h.history) == replayLimit {
		copy(h.history, h.history[1:])
		h.history = h.history[:replayLimit-1]
	}
	h.history = append(h.history, *msg)
	if h.broadcastLocked(OutgoingMessage{Type: "MESSAGE", Message: msg}) {
		h.publishPresenceLocked()
	}
	return msg
}

func (h *Hub) setTyping(c *Client, typing bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	name := h.clients[c]
	if name == "" {
		return
	}
	if _, previous := h.typing[name]; previous == typing {
		return
	}
	if typing {
		h.typing[name] = struct{}{}
	} else {
		delete(h.typing, name)
	}
	if h.broadcastLocked(OutgoingMessage{Type: "TYPING", Typing: sortedNames(h.typing)}) {
		h.publishPresenceLocked()
	}
}

func (h *Hub) enqueueLocked(c *Client, msg OutgoingMessage) bool {
	select {
	case c.send <- msg:
		return false
	default:
		return h.removeLocked(c)
	}
}

func (h *Hub) broadcastLocked(msg OutgoingMessage) (evicted bool) {
	for c, name := range h.clients {
		if name != "" && h.enqueueLocked(c, msg) {
			evicted = true
		}
	}
	return evicted
}

func (h *Hub) publishPresenceLocked() {
	for {
		// An eviction changes the snapshot. Send the corrected state before
		// returning, even if more clients filled up during this broadcast.
		if h.broadcastLocked(OutgoingMessage{Type: "USER_LIST", Users: sortedNames(h.names)}) {
			continue
		}
		if !h.broadcastLocked(OutgoingMessage{Type: "TYPING", Typing: sortedNames(h.typing)}) {
			return
		}
	}
}

func sortedNames(names map[string]struct{}) []string {
	result := make([]string, 0, len(names))
	for name := range names {
		result = append(result, name)
	}
	slices.Sort(result)
	return result
}

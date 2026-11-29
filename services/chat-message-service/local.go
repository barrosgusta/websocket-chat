package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"chat-message-service/dynamodb"
)

const historyLimit = 50

type localHistory struct {
	mu       sync.Mutex
	path     string
	messages []dynamodb.ChatMessage
}

func openLocalHistory(path string) (*localHistory, error) {
	history := &localHistory{path: path, messages: []dynamodb.ChatMessage{}}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return history, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(data, &history.messages); err != nil {
		return nil, err
	}
	return history, nil
}

func (h *localHistory) recent() ([]dynamodb.ChatMessage, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	return slices.Clone(h.messages), nil
}

func (h *localHistory) save(msg dynamodb.ChatMessage) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, saved := range h.messages {
		if saved.Id == msg.Id {
			return nil
		}
	}

	next := append(slices.Clone(h.messages), msg)
	// Keep the newest entries even if two gateway requests arrive out of order.
	slices.SortFunc(next, func(a, b dynamodb.ChatMessage) int {
		first, _ := time.Parse(time.RFC3339Nano, a.Timestamp)
		second, _ := time.Parse(time.RFC3339Nano, b.Timestamp)
		return first.Compare(second)
	})
	if len(next) > historyLimit {
		next = next[len(next)-historyLimit:]
	}

	dir := filepath.Dir(h.path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	file, err := os.CreateTemp(dir, ".history-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	defer file.Close()
	if err := json.NewEncoder(file).Encode(next); err != nil {
		return err
	}
	if err := file.Sync(); err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	if err := os.Rename(file.Name(), h.path); err != nil {
		return err
	}
	h.messages = next
	return nil
}

func (h *localHistory) receive(w http.ResponseWriter, r *http.Request) {
	// This endpoint is for the gateway in local mode. Reject browser requests.
	if len(r.Header.Values("Origin")) != 0 || r.Header.Get("Content-Type") != "application/json" {
		http.Error(w, "expected internal JSON request", http.StatusForbidden)
		return
	}
	var msg dynamodb.ChatMessage
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	if err := decoder.Decode(&msg); err != nil || msg.Id == "" || msg.User == "" || msg.Text == "" {
		http.Error(w, "invalid message", http.StatusBadRequest)
		return
	}
	if _, err := time.Parse(time.RFC3339Nano, msg.Timestamp); err != nil {
		http.Error(w, "invalid timestamp", http.StatusBadRequest)
		return
	}
	if err := h.save(msg); err != nil {
		http.Error(w, "failed to save message", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

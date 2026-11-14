package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"chat-message-service/dynamodb"
)

func TestLocalHistorySurvivesReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "nested", "history.json")
	history, err := openLocalHistory(path)
	if err != nil {
		t.Fatal(err)
	}

	var group sync.WaitGroup
	for i := range 60 {
		group.Add(1)
		go func() {
			defer group.Done()
			msg := dynamodb.ChatMessage{
				Id: fmt.Sprint(i), User: "Alice", Text: "Synthetic message",
				Timestamp: time.Unix(int64(i), 0).UTC().Format(time.RFC3339Nano),
			}
			if err := history.save(msg); err != nil {
				t.Error(err)
			}
		}()
	}
	group.Wait()
	if err := history.save(dynamodb.ChatMessage{Id: "59", Text: "duplicate"}); err != nil {
		t.Fatal(err)
	}
	reopened, err := openLocalHistory(path)
	if err != nil {
		t.Fatal(err)
	}
	messages, err := reopened.recent()
	if err != nil {
		t.Fatal(err)
	}
	if len(messages) != 50 || messages[0].Id != "10" || messages[49].Text != "Synthetic message" || messages[49].Id != "59" {
		t.Fatalf("wrong persisted history: %+v", messages)
	}
}

func TestLocalRoutesAndHistoryOrigin(t *testing.T) {
	history, err := openLocalHistory(filepath.Join(t.TempDir(), "history.json"))
	if err != nil {
		t.Fatal(err)
	}
	const origin = "http://localhost:5173"
	router := routes(history.recent, history, origin)

	post := httptest.NewRequest(http.MethodPost, "/internal/messages", strings.NewReader(
		`{"id":"sample","user":"Alice","text":"Hello","timestamp":"2026-01-01T00:00:00Z"}`,
	))
	post.Header.Set("Content-Type", "application/json")
	post.Header.Set("Origin", origin)
	response := httptest.NewRecorder()
	router.ServeHTTP(response, post)
	if response.Code != http.StatusForbidden {
		t.Fatalf("browser write status = %d", response.Code)
	}

	post = httptest.NewRequest(http.MethodPost, "/internal/messages", strings.NewReader(
		`{"id":"sample","user":"Alice","text":"Hello","timestamp":"2026-01-01T00:00:00Z"}`,
	))
	post.Header.Set("Content-Type", "application/json")
	response = httptest.NewRecorder()
	router.ServeHTTP(response, post)
	if response.Code != http.StatusNoContent {
		t.Fatalf("internal write status = %d: %s", response.Code, response.Body)
	}

	get := httptest.NewRequest(http.MethodGet, "/history", nil)
	get.Header.Set("Origin", origin)
	response = httptest.NewRecorder()
	router.ServeHTTP(response, get)
	if response.Code != http.StatusOK || response.Header().Get("Access-Control-Allow-Origin") != origin {
		t.Fatalf("history read status = %d, headers = %v", response.Code, response.Header())
	}
	var messages []dynamodb.ChatMessage
	if err := json.Unmarshal(response.Body.Bytes(), &messages); err != nil || len(messages) != 1 || messages[0].Id != "sample" {
		t.Fatalf("unexpected history response: %s (%v)", response.Body, err)
	}

	get.Header.Set("Origin", "https://untrusted.example")
	response = httptest.NewRecorder()
	router.ServeHTTP(response, get)
	if response.Code != http.StatusForbidden || response.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("untrusted origin status = %d, headers = %v", response.Code, response.Header())
	}

	response = httptest.NewRecorder()
	routes(history.recent, nil, origin).ServeHTTP(response, post)
	if response.Code != http.StatusNotFound {
		t.Fatalf("local ingestion route exposed in AWS mode: %d", response.Code)
	}
}

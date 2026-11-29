package main

import (
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"chat-message-service/dynamodb"
	"chat-message-service/handler"
	"chat-message-service/sqs"
)

func routes(recent func() ([]dynamodb.ChatMessage, error), local *localHistory, allowed string) http.Handler {
	origins := make(map[string]struct{})
	for _, origin := range strings.Split(allowed, ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			origins[origin] = struct{}{}
		}
	}
	getHistory := handler.GetMessages(recent)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /history", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Vary", "Origin")
		values := r.Header.Values("Origin")
		if len(values) != 0 {
			if _, ok := origins[values[0]]; len(values) != 1 || !ok {
				http.Error(w, "origin not allowed", http.StatusForbidden)
				return
			}
			w.Header().Set("Access-Control-Allow-Origin", values[0])
		}
		getHistory(w, r)
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	if local != nil {
		mux.HandleFunc("POST /internal/messages", local.receive)
	}
	return mux
}

func main() {
	mode := os.Getenv("CHAT_MODE")
	addr := os.Getenv("LISTEN_ADDR")
	allowed := os.Getenv("CHAT_ALLOWED_ORIGINS")
	var local *localHistory
	var recent func() ([]dynamodb.ChatMessage, error)

	switch mode {
	case "local":
		if addr == "" {
			addr = "127.0.0.1:8081"
		}
		if allowed == "" {
			allowed = "http://localhost:5173,http://127.0.0.1:5173"
		}
		path := os.Getenv("CHAT_HISTORY_FILE")
		if path == "" {
			path = ".chatapp/history.json"
		}
		var err error
		local, err = openLocalHistory(path)
		if err != nil {
			log.Fatalf("open local history: %v", err)
		}
		recent = local.recent
	case "", "aws":
		if addr == "" {
			addr = ":8081"
		}
		if strings.TrimSpace(allowed) == "" {
			log.Fatal("CHAT_ALLOWED_ORIGINS must list at least one browser origin")
		}
		dynamodb.Init()
		consumer := sqs.NewSQSConsumer()
		go consumer.StartConsuming()
		recent = dynamodb.GetRecentMessages
	default:
		log.Fatalf("invalid CHAT_MODE %q (expected local or aws)", mode)
	}

	server := &http.Server{
		Addr: addr, Handler: routes(recent, local, allowed),
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 15 * time.Second,
	}
	log.Printf("Message service listening on %s", addr)
	log.Fatal(server.ListenAndServe())
}

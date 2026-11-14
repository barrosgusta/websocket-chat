package handler

import (
	"encoding/json"
	"net/http"

	"chat-message-service/dynamodb"
)

func GetMessages(recent func() ([]dynamodb.ChatMessage, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		messages, err := recent()
		if err != nil {
			http.Error(w, "failed to get messages", http.StatusInternalServerError)
			return
		}
		if messages == nil {
			messages = []dynamodb.ChatMessage{}
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		json.NewEncoder(w).Encode(messages)
	}
}

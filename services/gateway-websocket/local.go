package main

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"strings"
)

type localProducer struct {
	url    string
	client *http.Client
}

func newLocalProducer() *localProducer {
	url := os.Getenv("LOCAL_MESSAGE_SERVICE_URL")
	if url == "" {
		url = "http://127.0.0.1:8081"
	}
	return &localProducer{url: strings.TrimRight(url, "/") + "/internal/messages", client: &http.Client{}}
}

func (p *localProducer) SendMessage(ctx context.Context, body string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.url, strings.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := p.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent {
		return fmt.Errorf("message service returned HTTP %d", resp.StatusCode)
	}
	return nil
}

package sqs

import (
	"context"
	"log"
	"os"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/service/sqs"
)

type Producer interface {
	SendMessage(ctx context.Context, body string) error
}

type SQSProducer struct {
	client   *sqs.Client
	queueURL string
}

func NewSQSProducer(ctx context.Context) *SQSProducer {
	queueURL := os.Getenv("SQS_QUEUE_URL")
	if queueURL == "" {
		log.Fatal("SQS_QUEUE_URL is not set")
	}
	cfg, err := config.LoadDefaultConfig(ctx)
	if err != nil {
		log.Fatalf("load AWS config: %v", err)
	}
	return &SQSProducer{client: sqs.NewFromConfig(cfg), queueURL: queueURL}
}

func (p *SQSProducer) SendMessage(ctx context.Context, body string) error {
	_, err := p.client.SendMessage(ctx, &sqs.SendMessageInput{
		QueueUrl:    aws.String(p.queueURL),
		MessageBody: aws.String(body),
	})
	return err
}

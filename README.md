# Relay Chat

A real-time chat built with Go, WebSockets, and React. Two browser sessions share messages, typing indicators, and presence. A second Go service stores recent messages. The local demo runs without an AWS account.

[Open the live demo](https://relay-chat-demo.onrender.com/). Open it in two tabs and join with different nicknames to exchange sample messages. The free instance can take a moment to wake up, and its history resets when it restarts.

![Desktop chat with two messages and the online member list](docs/chatapp-demo.png)

[Watch two clients exchange messages](docs/chatapp-walkthrough.gif) · [View the mobile layout](docs/chatapp-mobile.png) · [Explore the architecture](#architecture)

## Run locally

Use Go 1.27.4 or newer, Node.js 26.13.1 LTS with npm, Bash, and curl. From the repository root, run:

```sh
./scripts/demo.sh
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The script builds both Go binaries, runs `npm ci`, and serves a production frontend build. It uses loopback ports 5173, 8080, and 8081. Press Ctrl+C to stop all three processes.

Docker Compose can run the two backends if you only have Node.js and Docker installed:

```sh
docker compose up --build -d
(cd chatapp-frontend && npm ci && npm run dev)
```

## Two-minute walkthrough

1. Open two tabs and join as **Alice** and **Bob**. Each tab shows both names. Trying **Bob** in a third tab shows “Name taken.”
2. Send “Hello, Bob” from Alice. Start typing a reply as Bob and check that Alice sees the typing indicator. Use **Shift+Enter** to add a line and **Enter** to send. Check that the reply appears for Alice and the indicator clears.
3. Select **Leave room** in Bob's tab and watch his name disappear from Alice's list. Join as Bob again and send another message. To see automatic reconnection in the local demo, leave the tabs open, stop the demo, and start it again. The tabs show “Reconnecting…” until the gateway returns.
4. Open a fresh tab to see saved messages before joining. In the local demo, restart the services to check that the messages persist. You can also inspect the local API with `curl -fsS http://127.0.0.1:8081/history`.

Local history keeps up to 50 messages in `.chatapp/history.json`. Set `CHAT_HISTORY_FILE` to an absolute path to use a separate file. Compose stores the file in the `chat-history` volume, which persists across `docker compose down` and `up`.

## Architecture

```mermaid
flowchart LR
    Browser["React browser client"] <-->|"WebSocket · messages, presence, typing"| Gateway["Go WebSocket gateway"]
    Browser -->|"GET /history"| History["Go message service"]
    Gateway -->|"Local · internal HTTP POST"| History
    History -->|"Local · atomic JSON file replacement"| File[("Local history")]
    Gateway -->|"AWS · publish"| SQS["Amazon SQS"]
    SQS -->|"AWS · poll and acknowledge"| History
    History -->|"AWS · store and read"| DB[("DynamoDB")]
```

The gateway serializes membership changes and fan-out under one mutex. Each connection has a bounded outgoing queue and a dedicated writer. If its queue fills, the gateway evicts that client and updates presence for the remaining clients. Ping/pong and write deadlines handle stalled connections.

Messages reach connected clients before storage completes. This keeps live delivery independent of history latency, and a failed publish can leave a gap in saved history. The running gateway replays its last 50 messages when a client reconnects, and the client merges that replay and the saved history by message ID. After a gateway restart, catch-up uses the messages available from storage. Local mode uses direct HTTP and a single file writer. AWS mode uses SQS for asynchronous processing, and the consumer deletes queue entries after a successful DynamoDB write. Display names are session labels. Presence and live broadcast are scoped to one gateway process.

See [deployment architecture and configuration](docs/deployment.md) for EKS, TLS endpoints, origin allowlists, and the manual AWS workflow.

## Validation

```sh
(cd services/gateway-websocket && go test -race -count=30 ./...)
(cd services/chat-message-service && go test -race -count=10 ./...)
(cd chatapp-frontend && npm ci && npm run lint && npm run build)
(cd chatapp-frontend && npx playwright install chromium && npm run test:e2e)
```

The gateway tests exercise concurrent joins, fan-out and disconnects, slow-client eviction, duplicate names, rejoining, and origin checks. Message-service tests cover concurrent file writes, duplicate IDs, retention, and reopening the file. The Chromium test starts the production React build and both Go services on ports 5173, 8080, and 8081. It exercises two browser sessions and uses a temporary history file. See [validation notes](docs/validation.md) for the baseline and the checks run.

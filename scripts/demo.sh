#!/usr/bin/env bash
set -eo pipefail

install=true
case "${1:-}" in
  "") ;;
  --skip-install) install=false ;;
  *) echo "Usage: $0 [--skip-install]" >&2; exit 2 ;;
esac

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
build="$(mktemp -d)"
pids=()
cleanup() {
  for pid in "${pids[@]}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  rm -f -- "$build/gateway" "$build/message-service"
  rmdir -- "$build"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

for port in 5173 8080 8081; do
  if curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$port/"; then
    echo "Port $port is already serving HTTP. Free it before starting the demo." >&2
    exit 1
  fi
done

(cd "$root/services/chat-message-service" && go build -o "$build/message-service" .)
(cd "$root/services/gateway-websocket" && go build -o "$build/gateway" .)
(
  cd "$root/chatapp-frontend"
  if "$install"; then npm ci; fi
  VITE_WS_URL=ws://127.0.0.1:8080/ws VITE_CHAT_SERVICE_URL=http://127.0.0.1:8081 npm run build
)

CHAT_ALLOWED_ORIGINS=http://127.0.0.1:5173,http://localhost:5173 CHAT_MODE=local LISTEN_ADDR=127.0.0.1:8081 CHAT_HISTORY_FILE="${CHAT_HISTORY_FILE:-$root/.chatapp/history.json}" "$build/message-service" &
pids+=("$!")
for attempt in {1..50}; do
  if curl -fsS http://127.0.0.1:8081/health >/dev/null 2>&1; then break; fi
  sleep 0.1
done
curl -fsS http://127.0.0.1:8081/health >/dev/null

CHAT_ALLOWED_ORIGINS=http://127.0.0.1:5173,http://localhost:5173 CHAT_MODE=local LISTEN_ADDR=127.0.0.1:8080 LOCAL_MESSAGE_SERVICE_URL=http://127.0.0.1:8081 "$build/gateway" &
pids+=("$!")
for attempt in {1..50}; do
  if curl -fsS http://127.0.0.1:8080/health >/dev/null 2>&1; then break; fi
  sleep 0.1
done
curl -fsS http://127.0.0.1:8080/health >/dev/null

cd "$root/chatapp-frontend"
./node_modules/.bin/vite preview --host 127.0.0.1 --port 5173 --strictPort &
pids+=("$!")

while true; do
  for pid in "${pids[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "A demo service exited. See the logs above." >&2
      exit 1
    fi
  done
  sleep 1
done

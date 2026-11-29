#!/bin/sh
set -eu

RELAY_DEMO_ORIGIN=${RELAY_DEMO_ORIGIN:-${RENDER_EXTERNAL_URL:-}}
case "$RELAY_DEMO_ORIGIN" in
  https://?*|http://localhost:?*|http://127.0.0.1:?*) ;;
  *) echo "Set RELAY_DEMO_ORIGIN to the public HTTPS origin or a local HTTP origin." >&2; exit 1 ;;
esac
export RELAY_DEMO_ORIGIN
export CHAT_MODE=local CHAT_ALLOWED_ORIGINS="$RELAY_DEMO_ORIGIN"

state_dir=$(mktemp -d)
pids=""
cleanup() {
  for pid in $pids; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
  if [ -f "$state_dir/history.json" ]; then unlink "$state_dir/history.json"; fi
  rmdir "$state_dir" 2>/dev/null || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

LISTEN_ADDR=127.0.0.1:18081 CHAT_HISTORY_FILE="$state_dir/history.json" ./bin/message-service &
pids="$!"
LISTEN_ADDR=127.0.0.1:18080 LOCAL_MESSAGE_SERVICE_URL=http://127.0.0.1:18081 ./bin/gateway &
pids="$pids $!"
caddy run --config ./Caddyfile --adapter caddyfile &
pids="$pids $!"

while true; do
  for pid in $pids; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "A recruiter demo service exited." >&2
      exit 1
    fi
  done
  sleep 1
done

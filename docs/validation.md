# Validation

## Baseline on `main`

Cloned the private repository with `gh repo clone barrosgusta/chatapp` and confirmed GitHub's default branch at `242c38ac233ae65a6d86f9be318a2b6a6cb9a2d9`.

| Check | Result |
| --- | --- |
| Gateway `go test ./...` | Passed. |
| Gateway `go test -race -count=10 ./...` | Failed with three race detector reports. `Hub.Run` wrote to the client map while `broadcastUserList` iterated it from a connection handler. |
| Frontend `npm ci` | Failed with `EUSAGE`. The lockfile lacked platform packages for SWC, Tailwind, esbuild, Lightning CSS, and Rollup. |
| Frontend `npm install && npm run build` | Passed after npm repaired the local lockfile. |
| WebSocket upgrade with `Origin: https://untrusted.example` | The locally started baseline returned HTTP 101. |
| `git show main:.github/workflows/ci-cd.yaml` | The PR trigger could reach AWS credential setup, image pushes, S3 sync, Terraform init and plan, and the Helm job. Terraform apply alone had a push-to-main guard. Verified by workflow inspection. |

## Feature branch

Validated on macOS arm64 using Go 1.24.3, Node.js 24.22.3, npm 11.21.2, and Chromium.

```sh
(cd services/gateway-websocket && go test -race -count=30 -timeout=60s ./... && go vet ./...)
(cd services/chat-message-service && go test -race -count=10 -timeout=60s ./... && go vet ./...)
(cd chatapp-frontend && npm ci && npm run build && npm run lint && npm audit --omit=dev)
bash -n scripts/demo.sh
go run github.com/rhysd/actionlint/cmd/actionlint@v1.7.7
helm lint deploy/helm/gateway-websocket deploy/helm/chat-message-service
git diff --check
```

- **Gateway** — Tests passed for concurrent registration, message fan-out, and repeated disconnect. The slow-client test filled the outbound queue, verified eviction, and checked the remaining client's messages and updated presence. Handshake tests covered local and deployed allowlist entries, origin-free clients, untrusted and lookalike domains, and opaque origins.
- **Browser** — Ran `./scripts/demo.sh` and used independent Chromium browser contexts. Alice and Bob traded messages, saw each other online, and saw the typing indicator clear after a send. A duplicate Bob was rejected. Closing Bob's WebSocket disabled his composer during reconnect, removed him from Alice's list, and allowed him to rejoin automatically and resume messaging. Closing Bob's tab removed his presence. In a fresh clone of the feature branch, both open browser sessions also rejoined automatically after a full demo restart.
- **History** — A fresh browser context loaded the synthetic messages. Compared `curl -fsS http://127.0.0.1:8081/history` before and after restarting the demo. The responses matched byte for byte and a fresh tab showed all three messages after restart. The storage test also covered retention of the newest 50 messages and duplicate IDs.
- **Deployment config** — Actionlint passed. Both Helm charts linted and rendered a comma-separated origin list as a single environment variable. Compose YAML and volume wiring were inspected locally.
- **Frontend** — Clean install and build passed in a fresh clone with zero tracked changes. ESLint reported two existing Fast Refresh warnings. The npm audit reported zero vulnerabilities with `--omit=dev` and seven moderate findings in the development lint dependency chain.

AWS resources, hosted Actions runs, and container execution are outside the validation above. GitHub branch protection is a repository setting. The local workflow makes both race tests mandatory jobs in CI and gates manual deployment on them.

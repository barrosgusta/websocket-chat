# AWS deployment architecture

Terraform describes ECR repositories, an EKS cluster and its networking, an SQS queue, a DynamoDB table, and the frontend S3 bucket. Helm runs one gateway and one message-service replica in EKS. The browser loads the build from an HTTPS frontend host backed by S3 and connects directly to the backend endpoints. The charts define Kubernetes LoadBalancer services. DNS, TLS termination for both backend endpoints, and HTTPS frontend delivery such as CloudFront are deployment prerequisites.

The gateway fans out live events in memory, then sends the message to SQS. The message service polls the queue, upserts to DynamoDB by message ID, and deletes the queue entry after the write. Standard SQS can redeliver messages. Reusing the same ID lets duplicate deliveries overwrite the same item. The history API scans up to 50 items in DynamoDB. The scan provides a limited snapshot without a newest-first guarantee. The browser sorts the records it receives by timestamp.

Keep a single gateway replica for shared presence and live messages. Horizontal scaling would need shared fan-out and presence coordination in addition to SQS. On reconnect the client rejoins with its previous display name, receives up to 50 recent messages from the running gateway, and refreshes saved history. The browser merges both sources by message ID. Gateway replay resets on process restart, so catch-up across a restart is limited to what the history endpoint returns.

## Configure a deployment

The examples use synthetic domains and identifiers.

| Setting | Example | Used by |
| --- | --- | --- |
| `CHAT_ALLOWED_ORIGINS` | `https://chat.example.com,https://preview.example.com` | Both Go services |
| `VITE_WS_URL` | `wss://gateway.example.com/ws` | Frontend build |
| `VITE_CHAT_SERVICE_URL` | `https://messages.example.com` | Frontend build |
| `AWS_REGION` | `us-east-1` | Go services and deploy runner |
| `SQS_QUEUE_URL` | `https://sqs.us-east-1.amazonaws.com/000000000000/chatapp-example` | Both Go services |
| `CHAT_MESSAGES_TABLE` | `chat_messages` | Message service |

Supply origin values exactly as a browser sends them, including a non-default port where applicable. Use comma-separated origins with no URL paths or trailing slashes. Local mode defaults to the two loopback frontend origins on port 5173. AWS mode requires an explicit allowlist. Browser handshakes with other origins receive HTTP 403. Requests from command-line clients without an Origin header are accepted. The same allowlist applies to browser access to `GET /history`. Display names and Origin checks provide no user authentication.

The [deployment workflow](../.github/workflows/deploy.yaml) runs by manual dispatch on `main` after the Go race tests, clean frontend build, and Chromium test pass. It expects existing infrastructure, TLS endpoints, and a GitHub `production` environment with the region, origin list and frontend URLs as variables. Configure `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `EKS_CLUSTER_NAME`, and `S3_BUCKET_NAME` as environment secrets. The runner publishes images tagged with the commit SHA, rolls out both Helm releases, and syncs the static build to S3. Terraform provisioning has its own lifecycle. Initialize state with your own pre-created backend bucket, for example `terraform -chdir=deploy/terraform init -backend-config=bucket=chatapp-example-state`. The provider lockfile pins AWS 6.73.0, Kubernetes 3.5.0, and TLS 4.4.2. An existing installation should supply its existing state bucket and review the provider upgrade against its state. The ALB controller service account keeps its existing Terraform resource address for state compatibility.

Terraform creates the `gateway-websocket` and `chat-message-service` Kubernetes service accounts in the `default` namespace. Each Helm chart uses its own account, and the Go SDK gets temporary credentials through IAM Roles for Service Accounts (IRSA). Set `SQS_QUEUE_URL` and `CHAT_MESSAGES_TABLE` from the Terraform outputs. Create `gateway-websocket-secrets` and `chat-message-service-secrets` in `default` with the applicable settings from the table. The charts accept `image.repository`, `image.tag`, and `allowedOrigins` overrides.

| Runtime | IAM actions | Resource |
| --- | --- | --- |
| Gateway | `sqs:SendMessage` | Chat message queue |
| Message service | `sqs:ReceiveMessage`, `sqs:DeleteMessage` | Chat message queue |
| Message service | `dynamodb:PutItem`, `dynamodb:Scan` | Chat history table |

The deployment runner uses its own AWS credentials for publishing images and syncing the frontend to S3.

### Upgrade from the shared runtime role

If an existing installation still uses `chatapp-serviceaccount`, migrate the running workloads before removing their old role:

1. Review and apply a targeted Terraform plan for `kubernetes_service_account_v1.runtime` and its dependencies. This creates the two accounts, their roles, and their policies while the old role is still available.
2. Roll out both Helm charts and confirm that the deployments use the new accounts. Send a test message and confirm it appears in saved history.
3. Review and apply a full Terraform plan to remove the old shared role and its policy attachments. Remove the former Kubernetes service account once no workloads use it.

## Hosted recruiter demo

The [demo image](../deploy/recruiter-demo/Dockerfile) packages the React frontend and both Go services. Caddy serves the frontend and proxies WebSockets and the read-only history endpoint through the same origin. The Go services bind to loopback and use local mode. The public room keeps the last 50 messages in temporary history that resets when the service restarts.

Build and run the image from the repository root:

```sh
docker build -f deploy/recruiter-demo/Dockerfile -t relay-chat-demo .
docker run --rm -p 127.0.0.1:10000:10000 -e RELAY_DEMO_ORIGIN=http://127.0.0.1:10000 relay-chat-demo
```

For a Render demo, create a separate Free web service from the public repository URL. Select the Docker runtime, use the repository root as the build context, set the Dockerfile path to `deploy/recruiter-demo/Dockerfile`, and set the health check path to `/health`. Render supplies `PORT` and `RENDER_EXTERNAL_URL`. The demo uses local storage and needs no AWS credentials.

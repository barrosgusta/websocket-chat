# AWS deployment architecture

Terraform describes ECR repositories, an EKS cluster and its networking, an SQS queue, a DynamoDB table, and the frontend S3 bucket. Helm runs one gateway and one message-service replica in EKS. The browser loads the build from an HTTPS frontend host backed by S3 and connects directly to the backend endpoints. The charts define Kubernetes LoadBalancer services. DNS, TLS termination for both backend endpoints, and HTTPS frontend delivery such as CloudFront are deployment prerequisites.

The gateway fans out live events in memory, then sends the message to SQS. The message service polls the queue, upserts to DynamoDB by message ID, and deletes the queue entry after the write. Standard SQS can redeliver messages. Reusing the same ID lets duplicate deliveries overwrite the same item. The history API scans up to 50 items in DynamoDB. The scan provides a limited snapshot without a newest-first guarantee. The browser sorts the records it receives by timestamp.

Keep a single gateway replica for shared presence and live messages. Horizontal scaling would need shared fan-out and presence coordination in addition to SQS. On reconnect the client rejoins with its previous display name and resumes live delivery. A page reload fetches saved history.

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

The workflow targets Kubernetes namespace `default`. Provision `chatapp-serviceaccount` there with the appropriate AWS role using [the example manifest](../k8s/serviceaccount-chatapp.yaml) and ensure its namespace and name match the IRSA trust policy. Create `gateway-websocket-secrets` and `chat-message-service-secrets` there with the applicable runtime settings from the table. The Go SDK uses its default credential chain, which can use IRSA when configured. The charts accept `image.repository`, `image.tag`, and `allowedOrigins` overrides.

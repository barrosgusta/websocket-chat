FROM node:26.13.1-trixie-slim AS frontend
WORKDIR /src
COPY chatapp-frontend/package.json chatapp-frontend/package-lock.json ./
RUN npm ci
COPY chatapp-frontend/ ./
ENV VITE_HOSTED_DEMO=true VITE_WS_URL=/ws VITE_CHAT_SERVICE_URL=/api
RUN npm run build

FROM golang:1.27.4-trixie AS backend
ENV CGO_ENABLED=0
WORKDIR /src/gateway
COPY services/gateway-websocket/go.mod services/gateway-websocket/go.sum ./
RUN go mod download
COPY services/gateway-websocket/ ./
RUN go build -trimpath -o /out/gateway .

WORKDIR /src/messages
COPY services/chat-message-service/go.mod services/chat-message-service/go.sum ./
RUN go mod download
COPY services/chat-message-service/ ./
RUN go build -trimpath -o /out/message-service .

FROM caddy:2.11.9-alpine
WORKDIR /app
ENV XDG_CONFIG_HOME=/tmp XDG_DATA_HOME=/tmp
COPY --from=frontend /src/dist ./dist
COPY --from=backend /out/ ./bin/
COPY deploy/recruiter-demo/Caddyfile ./
COPY --chmod=0555 deploy/recruiter-demo/start.sh ./
USER 10001:10001
EXPOSE 10000
ENTRYPOINT ["/app/start.sh"]
CMD []

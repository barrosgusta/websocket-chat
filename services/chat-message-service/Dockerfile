FROM golang:1.27.4-trixie AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -o /out/chat-service .

RUN mkdir -p /out/data && touch /out/data/.keep

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/chat-service /chat-service
COPY --from=build --chown=65532:65532 /out/data/ /data/
USER 65532:65532
ENTRYPOINT ["/chat-service"]

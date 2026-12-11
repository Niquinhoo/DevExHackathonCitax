# Multi-stage Dockerfile for Citax Vault multisig coordinator & audit API (api-rust)
FROM rust:1.86-slim AS builder

WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY seed ./seed

RUN cargo build --release --locked

FROM debian:bookworm-slim AS runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /app/target/release/api-rust /usr/local/bin/api-rust

ENV API_PORT=8080
ENV API_STATE_PATH=/app/data/state.json
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD curl -fsS http://127.0.0.1:${API_PORT}/health || exit 1

CMD ["api-rust"]

# Toolchain for build/test/deploy (preprod): just, aiken, node 22, rust.
# The repo is mounted at /workspace by compose.yaml; nothing is copied in.
FROM node:22-bookworm-slim AS node

FROM rust:1-bookworm

ARG AIKEN_VERSION=v1.1.24
ARG JUST_VERSION=1.40.0
ARG YACI_DEVKIT_VERSION=0.12.0

COPY --from=node /usr/local/bin/node /usr/local/bin/
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

RUN curl -fsSL "https://github.com/aiken-lang/aiken/releases/download/${AIKEN_VERSION}/aiken-x86_64-unknown-linux-musl.tar.gz" \
    | tar -xz --strip-components=1 -C /usr/local/bin aiken-x86_64-unknown-linux-musl/aiken \
 && curl -fsSL "https://github.com/casey/just/releases/download/${JUST_VERSION}/just-${JUST_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
    | tar -xz -C /usr/local/bin just

# Local devnet for `just test` (devnet/scripts/devnet-test.sh skips without it).
# The linux-x64 package is large; retries survive flaky connections.
RUN npm install -g --fetch-retries=5 --fetch-timeout=600000 "@bloxbean/yaci-devkit@${YACI_DEVKIT_VERSION}" && command -v yaci-devkit

WORKDIR /workspace
CMD ["sleep", "infinity"]

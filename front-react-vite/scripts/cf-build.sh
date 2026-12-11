#!/usr/bin/env sh
# Workers Builds build command for citax-front (root directory: front-react-vite).
# The front bundles the off-chain library, which inlines blueprint/plutus.json,
# so the blueprint must be built from on-chain/ first (same Aiken as CI).
set -eu
AIKEN_VERSION="${AIKEN_VERSION:-v1.1.24}"

if ! command -v aiken >/dev/null 2>&1; then
  mkdir -p "$HOME/.local/bin"
  curl -fsSL "https://github.com/aiken-lang/aiken/releases/download/${AIKEN_VERSION}/aiken-x86_64-unknown-linux-musl.tar.gz" \
    | tar -xz --strip-components=1 -C "$HOME/.local/bin" aiken-x86_64-unknown-linux-musl/aiken
  export PATH="$HOME/.local/bin:$PATH"
fi

(cd ../on-chain && aiken build && cp -f plutus.json ../blueprint/plutus.json)
npm --prefix ../off-chain ci
npm ci
npm run build -- --mode cloudflare

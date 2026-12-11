# Deploy on Cloudflare Workers

One Worker per folder. Chain access goes through Demeter (Preprod, Blockfrost-compatible).

| Folder | Worker | What it serves |
|---|---|---|
| `api-rust/` | `citax-api` | Axum API, run as a Cloudflare Container from `api-rust/Dockerfile` |
| `front-react-vite/` | `citax-front` | PWA static assets + `/chain/*` proxy to Demeter (key kept as a secret) |

Requirements: a Workers Paid account (Containers), Docker running (for the API image), and `npx wrangler login` once.

## Live (deployed 2026-12-11)

| Worker | URL | Check |
|---|---|---|
| `citax-api` | https://citax-api.nicotrib699.workers.dev | `/health` returns `{"status":"ok","network":"preprod",...}` |
| `citax-front` | https://citax-front.nicotrib699.workers.dev | `/` and `/audit/<id>` load; `/chain/*` needs the `DEMETER_URL` secret |

`front-react-vite/.env.cloudflare` already points `VITE_API_URL` at the `citax-api` URL above.

## Auto-deploy on push to `main` (GitHub Actions)

| Workflow | Deploys | Runs when a push to `main` touches |
|---|---|---|
| `.github/workflows/deploy-api.yml` | `citax-api` | `api-rust/**` |
| `.github/workflows/deploy-front.yml` | `citax-front` | `front-react-vite/**`, `off-chain/**`, `on-chain/**` (the front bundles both) |

Both can also be run by hand (*Actions → Run workflow*). `front-react-vite/scripts/cf-build.sh` builds the blueprint with the CI-pinned Aiken, then off-chain, then the front.

Repo secrets (one time): `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` (Account API token from the *Edit Cloudflare Workers* template, plus *Containers: Edit* for the API image).

## 1. API

```bash
cd api-rust
npm ci
npm run deploy        # builds the image, pushes it, prints https://citax-api.<subdomain>.workers.dev
```

The first request after the container sleeps takes a few seconds (cold start). State lives inside the container and resets when it sleeps (24 h idle).

## 2. Front

```bash
cd front-react-vite
npm ci
# Demeter endpoint with its key, e.g. https://<dmtr-key>.cardano-preprod.blockfrost-m1.dmtr.host/api/v0
npx wrangler secret put DEMETER_URL
# Set VITE_API_URL in .env.cloudflare to the API URL from step 1, then:
npm run deploy        # vite build --mode cloudflare + wrangler deploy
```

`npm run deploy` needs `blueprint/plutus.json` (run `just build` at the root first): the front bundles the off-chain library, which reads it.

## Check

- `https://citax-front.<subdomain>.workers.dev/audit/<vault-id>` loads on a hard refresh (SPA fallback).
- `https://citax-front.<subdomain>.workers.dev/chain/epochs/latest` returns JSON (the Demeter proxy works).
- `https://citax-api.<subdomain>.workers.dev/health` returns OK.

Custom domain: add it later under each Worker's *Settings → Domains & Routes*, then update `VITE_API_URL` and redeploy the front.

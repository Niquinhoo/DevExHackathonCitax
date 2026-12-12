# Live QA Report — Citax Vault (Cloudflare Workers + Cardano Preprod)

End-to-end verification log against the live public deployment and Cardano Preprod. Every check below was executed against real infrastructure (no synthetic tx hashes, no mocked Preprod endpoints).

## 1. Environment Under Test

| Surface | URL / Artifact | Verification |
|---|---|---|
| Frontend PWA | `https://citax-front.nicotrib699.workers.dev` | `HTTP 200` |
| Interactive 2-min Tour | `https://citax-front.nicotrib699.workers.dev/try` | `HTTP 200` |
| Public Proof-of-Treasury | `https://citax-front.nicotrib699.workers.dev/audit/main-treasury` | `HTTP 200` |
| Demeter Chain Proxy | `https://citax-front.nicotrib699.workers.dev/chain/epochs/latest` | `HTTP 200` (`epoch: 331`, server-side auth) |
| Multisig & Audit API (`api-rust`) | `https://citax-api.nicotrib699.workers.dev/health` | `HTTP 200` (`vaults_count: 2`, `proposals_count: 2`, `streams_count: 2`, `escrows_count: 3`) |
| 90s Full Preprod Demo Video (R2) | `https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-90s-1080p.mp4` | `HTTP 200` |
| Video Poster (R2) | `https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-poster.jpg` | `HTTP 200` |
| Blueprint ↔ Preprod Drift Check | `node off-chain/scripts/check-preprod.mjs` | `7/7 OK (0 drift)` |

---

## 2. Run 1 — Live Blind UX Audit (Pre-Fix Findings)

A blind first-time user walkthrough of the live Cloudflare Workers deployment uncovered four concrete issues:

| ID | Severity | Finding | Fix Commit / Task | Status |
|---|---|---|---|---|
| `QA-01` | High | Wallet-less clicks on Propose / Create Vault / Execute could produce synthetic `bbbb…` tx hashes that 404 on Cardanoscan. | `bd0630a` (`T-15.1`): blocked wallet-less submits across `PreFlightSimulator`, `CreateVault`, and `ProposalsInbox`; removed synthetic hash generation. | **FIXED** |
| `QA-02` | Medium | UI defaulted to Spanish-only with no English switch for non-Spanish-speaking users. | `bd0630a`, `e03cd20` (`T-15.2`): added `i18n.ts` (`EN`/`ES` toggle with automatic `navigator.language` detection, defaulting to `EN` for English browsers). | **FIXED** |
| `QA-03` | Medium | Batch Payroll pre-filled recipients totaled `1,050 ADA` (exceeding the `400 ADA` live Preprod vault balance) and `<select>` rendered a duplicate chevron in Chromium. | `bd0630a` (`T-15.3`): lowered default batch to `150 ADA` (`60 + 50 + 40`) and normalized `-webkit-appearance` / `-moz-appearance`. | **FIXED** |
| `QA-04` | Low | Shared `citax-api` held four leftover smoke-test vaults alongside the two canonical Preprod vaults. | `7d43846` (`T-15.4`): reset `citax-api` to clean seed (`2` vaults: `main-treasury` + `ai-agent-card`). | **FIXED** |
| `QA-05` | Low | Startup preset `fee_cap` parameter needed alignment with L1 inline constraints. | `3b0852e` (PR #16): fixed Startup preset `fee_cap` and verified with 23/23 frontend Vitest + `oxlint` 0 warnings. | **FIXED** |

---

## 3. Run 2 — Post-Fix Live Verification (PASS)

Executed on **2026-12-12** against production Workers and Cardano Preprod:

| # | Check | Expected | Result |
|---|---|---|---|
| 1 | `GET citax-api/health` | `status: "ok"`, `network: "preprod"`, clean seed (`vaults_count: 2`) | **PASS** |
| 2 | `GET citax-front/chain/epochs/latest` | Live Preprod epoch JSON via server-side Demeter proxy (no client API key required) | **PASS** (`epoch: 331`) |
| 3 | `GET citax-front/try` | Bilingual 2-minute interactive tour with honest *No-Wallet vs. CIP-30 Preprod* scope box | **PASS** |
| 4 | `GET citax-front/audit/main-treasury` | Public read-only Proof-of-Treasury portal + Catalyst Milestone PoA `.md`/`.json` SHA-256 export | **PASS** |
| 5 | AI Agent Prompt-Injection Sandbox | 3-step adversarial demo blocked on-chain by `spendingLimit`, `allowList`, and `protocol_fee_guard` | **PASS** |
| 6 | Secret / Key Hygiene | Zero `dmtr_blockfrost*` or `preprod*` keys committed or bundled in `front-react-vite/src/` | **PASS** (`0` hits) |
| 7 | Blueprint ↔ Preprod Parity | `node off-chain/scripts/check-preprod.mjs` checks all 5 validators, 3 vaults, and 7 CIP-33 refScripts | **PASS** (`7/7 OK, 0 drift`) |
| 8 | Adversarial On-Chain Suite | `just attack` (`aiken check -m fail_`) | **PASS** (`61/61 checks, 0 errors`) |
| 9 | L1 Size & CIP-33 Benchmark | `just benchmark` (`22,710 B` inline vs `1,656 B` CIP-33 live Preprod `aa821ff7`, `-91.7%`) | **PASS** |
| 10 | Full Preprod Tx Proofs | 8 live lifecycle flows (2-of-3 batch spend, AI Agent spend, CIP-33 5-rule spend, Vesting claim, Escrow approve, Pause-immune Refund) confirmed on Cardanoscan | **PASS** (see [`README.md`](../README.md#verified-live-demo-transactions)) |
| 11 | 90s Preprod Demo Media (R2) | 1080p MP4 and poster JPEG served directly over HTTPS | **PASS** (`HTTP 200`) |

**Verdict: 11/11 PASS.**

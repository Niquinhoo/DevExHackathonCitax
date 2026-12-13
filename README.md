# Citax Vault

[![CI](https://github.com/Niquinhoo/DevExHackathonCitax/actions/workflows/ci.yml/badge.svg)](https://github.com/Niquinhoo/DevExHackathonCitax/actions/workflows/ci.yml)

**Programmable Multisig Treasury, AI Agent Budget Cards, Atomic Batch Payroll & Milestone Escrow on Cardano.**

[`Try Live (/try)`](https://citax-front.nicotrib699.workers.dev/try) · [`Protocol Spec`](spec/citax-vault.md) · [`Architecture Decisions`](docs/tech-decisions.md) · [`Security & Threat Model`](SECURITY.md) · [`Live QA`](docs/QA.md) · [`Pitch PDF`](pitch/Pitch.pdf) · [`DevEx Feedback`](FEEDBACK.md) · [`Cloudflare Deploy`](DEPLOY.md)

Built by **Team Citax** for the **Cardano DevX Hackathon** (December 10–13, 2026) — *"Build DeFi on Cardano"*.

[![Watch 90s Preprod Demo — 3 Wallets, 2-of-3 Multisig, AI Agent Guardrails & Escrow](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-poster.jpg)](https://www.youtube.com/watch?v=6KrDKj1Baro)

> **90-second live Preprod pitch & demo** ([watch on YouTube](https://www.youtube.com/watch?v=6KrDKj1Baro) · [1080p MP4 backup](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-90s-1080p.mp4)) — or open the **[2-minute interactive tour (`/try`)](https://citax-front.nicotrib699.workers.dev/try)** in your browser without a wallet or API key.

---

## What Citax Vault Solves

In the AlphaGrowth Cardano PRIME audit, Cardano scored **43.8/100** in *Multisig & Treasury* (§2.15, p.20) and **50.0/100** in *Wallets / Smart Accounts* (§2.20, p.21 — explicitly calling out policy-bounded agentic wallets). Funded Project Catalyst teams (~2,221 proposals, 200M+ ADA awarded through Fund 14), DAOs, and startups still manage funds in single-key wallets or trade raw CBOR files over chat.

Citax Vault brings **Safe + Sablier** natively to Cardano's eUTxO model:

- **Main Treasury (M-of-N):** Shared vault with PR-style partial signing (`wallet.signTx(cbor, true)`) coordinated via `api-rust`, plus **atomic multi-recipient batch funding** (up to 25 linear `Vesting` streams or `milestone_escrow` deliverables in **1 transaction and 1 signature round**).
- **Operating Smart Accounts & AI Agent Cards (1-of-1):** Autonomous spending bounded by on-chain `withdraw-0` guardrails (`spendingLimit`, `allowList`, `protocol_fee_guard`) controlled only by the company admin, with a live **AI Agent Attack Sandbox**.
- **Proof-of-Treasury (`/audit/:vaultId`):** Public read-only portal showing live rules, active payroll streams, milestone hashes, and Preprod Cardanoscan links.

```mermaid
flowchart LR
  U[Browser PWA + CIP-30<br/>Pre-Flight Simulator] -->|partialSign CBOR & /audit| API[api-rust Axum<br/>Multisig Coordinator]
  U -->|MeshJS v2 off-chain| L1[(Cardano Preprod / Yaci)]
  L1 --- CL[ContractsLibrary v0.2.0<br/>Settings · Smart Wallet · Vesting]
  L1 --- V1[protocol_fee_guard<br/>withdraw-0 + CIP-69 publish]
  L1 --- V2[milestone_escrow<br/>Approve + pause-immune Refund]
```

## Team

| Member | Focus |
|---|---|
| **Matías Giménez** | `api-rust` multisig coordinator, frontend PWA, Bento UX & Preprod deployments |
| **Valentín Nolasco** | Protocol specification, security model & Aiken Plutus V3 validators |
| **Facundo Nicolás Triberti** | MeshJS v2 off-chain SDK, CLI, Yaci DevKit E2E, Cloudflare deploy & CI |

---

## Live Demo (Cloudflare Workers)

| Worker | URL |
|---|---|
| Interactive 2-min Tour (`/try`) | https://citax-front.nicotrib699.workers.dev/try |
| PWA (`citax-front`) | https://citax-front.nicotrib699.workers.dev |
| API (`citax-api`) | https://citax-api.nicotrib699.workers.dev/health |
| Chain via Demeter (proxy) | https://citax-front.nicotrib699.workers.dev/chain/epochs/latest |
| 90s Preprod Demo Video | [YouTube (1:30)](https://www.youtube.com/watch?v=6KrDKj1Baro) · [1080p MP4 backup](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-90s-1080p.mp4) · [`pitch/demo-script.md`](pitch/demo-script.md) |

Preprod network — **no API key needed** (our Worker proxies Demeter server-side). The first API call after idle takes a few seconds (container cold start). Deploy steps: [`DEPLOY.md`](DEPLOY.md).

<table>
  <tr>
    <td width="72%"><img src="docs/screens/try-tour.png" alt="Citax Vault /try 2-minute interactive Preprod tour (desktop)" /></td>
    <td width="28%"><img src="docs/screens/mobile-treasury.png" alt="Citax Vault Main Treasury 400 ADA live on Preprod (mobile PWA)" /></td>
  </tr>
</table>

### Project Map (5 Pillars)

| Area | Where to look |
|---|---|
| **Business & Innovation** | [`pitch/Pitch.pdf`](pitch/Pitch.pdf) (revenue model, Safe/Sablier benchmark, Catalyst demand) · [`pitch/pitch-script.md`](pitch/pitch-script.md) |
| **Technical Execution** | [`spec/citax-vault.md`](spec/citax-vault.md) · [`docs/tech-decisions.md`](docs/tech-decisions.md) (ADR D-01..D-08) · `just benchmark` |
| **Completion** | [Live `/try` tour](https://citax-front.nicotrib699.workers.dev/try) · 8 verified Preprod flows below · [`docs/QA.md`](docs/QA.md) (`11/11 PASS`) |
| **Security** | [`SECURITY.md`](SECURITY.md) · `just attack` (63 `fail_*`) · `just mutate` (`27/27` killed) · CI `check-preprod` (`0 drift`) |
| **Tooling (`cardano-init` + `ContractsLibrary`)** | First commit `db6371f` · 3 composed primitives (`Settings`, `Smart Wallet`, `Linear Vesting`) + CIP-33 · [`FEEDBACK.md`](FEEDBACK.md) |

## Preprod Deployment (Live & Verified)

All contracts, vaults, and 100% of redeemers are confirmed on **Cardano Preprod** ([`off-chain/deployments/preprod.json`](off-chain/deployments/preprod.json)):

### Contracts & Vaults

| Component | Script Address / Policy ID | Launch / Mint Tx |
|---|---|---|
| `ProtocolSettings` (`50 bps`, `1.5 ADA` min, `paused=false`) | Addr: `addr_test1wzl7k5kv2xpjxepl3jcjw0gm0tx4upw5vf3fasd4z8j9p8czvfvem`<br>NFT Policy: `bfeb52cc518323643f8cb1273d1b7acd5e05d462629ec1b511e4509f` | [`9bcb3ef0…3068`](https://preprod.cardanoscan.io/transaction/9bcb3ef0a55710dd2908b645300d2a271675ed7cf429a02e8e23ef6df9333068) |
| `milestone_escrow` (Plutus V3, hardened L1/L2) | Addr: `addr_test1wpye2an0lnkwy5u6e09lf06ljd5qagqup74awt72dyyqmmqaza8qy`<br>Script Hash: `4995766ffcece2539acbcbf4bf5f93680ea01c0fabd72fca69080dec` | Active 30 ADA lock: [`1bbbb7eb…8f49`](https://preprod.cardanoscan.io/transaction/1bbbb7ebfa4944751d3fe771ae2b39047402c6da7c326aa06fa0f621b5188f49) |
| `Linear Vesting` (ContractsLibrary v0.2.0) | Addr: `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` | Funded in [`ecdd1cd6…2446`](https://preprod.cardanoscan.io/transaction/ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446) |
| **Main Treasury (`main-treasury`, 2-of-3)** — `400 ADA` live | Addr: `addr_test1wqx0e8e6xa7n3u9t84sy5mqyxqhwepqnpr7rezr6ekvj6ngs6gujr`<br>Wallet Policy: `0cfc9f3a377d38f0ab3d604a6c04302eec841308fc3c887acd992d4d`<br>`protocol_fee_guard`: `11045f6db09377101ca0da6b94d6008721daad7cde6ca86bc1e498f6` | Config: [`9c6e8774…9a18`](https://preprod.cardanoscan.io/transaction/9c6e877487873df5edd1078b261f564eafd5ae78f24732e5aef56e4f7f589a18)<br>Mint: [`06ff7c73…acaf`](https://preprod.cardanoscan.io/transaction/06ff7c73ab997f5e11c2d2f0efae50884435f9cdc9cab3474e104cc28acbacaf) |
| **AI Agent Card (`ai-agent-card`, 1-of-1)** — `186.5 ADA` live (`spendingLimit < 100 ADA`, `allowList`, `protocol_fee_guard`) | Addr: `addr_test1wppkzqsk5fekfwfqxytza33snyue7uy3j6gvp4m63yj399q8wwflc`<br>Wallet Policy: `43610216a27364b92031162ec63099399f70919690c0d77a89251294`<br>`protocol_fee_guard`: `0b1d4492212c3a669cb59e5ae0661924b1204f63d421f06eecb3f0a5` | Config: [`972d3186…06db`](https://preprod.cardanoscan.io/transaction/972d3186e2de5bc6c048dcfefd384df73f94e40d40f250357fe34ef760d706db)<br>Mint: [`5cae7439…765c`](https://preprod.cardanoscan.io/transaction/5cae7439f48ece1f29f6e0441339f7141c574be822979073023db7d72b21765c) |
| **AI Agent Card Full (`ai-agent-card-full`, 1-of-1, CIP-33)** — all 5 guardrails (`spendingLimit < 25 ADA`, `periodLimit 100 ADA/day`, `window 60 s`, `allowList`, `feeCap 5 ADA`) + `protocol_fee_guard` | Addr: `addr_test1wrkd3zw003kqv92c39lxrh9p6e70a6gsyjwk0kfcuxgz7ngr4ssaq`<br>Wallet Policy: `ecd889cf7c6c061558897e61dca1d67cfee910249d67d938e1902f4d`<br>7 reference scripts at the unspendable `any []` native-script address | Config: [`607d068c…93ef`](https://preprod.cardanoscan.io/transaction/607d068c3ba8e555a9dc50116c5cfa2ac9c448699919516409fc5e446dd893ef)<br>Ref scripts: [`b640686a…9b3a`](https://preprod.cardanoscan.io/transaction/b640686af3ddf9142de8bc1d84994ef51e0d0d749e18a1c8cf4344ac3d199b3a) · [`ed8a3dfd…4ecd`](https://preprod.cardanoscan.io/transaction/ed8a3dfd48389805ba81115888c3cb35150807c8bddf18f82d6f9a9237214ecd)<br>Mint: [`fd32cd8f…eaa8`](https://preprod.cardanoscan.io/transaction/fd32cd8f4107feefcff684cc5183ab62815ac579e3261e606fffd68b74b9eaa8) |

### Verified Live Demo Transactions

| Flow | Details | Preprod Cardanoscan |
|---|---|---|
| Main Treasury Deposit | Funded `main-treasury` (2-of-3) with `500 tADA` | [`419cebe8…2f66`](https://preprod.cardanoscan.io/transaction/419cebe8e918d33c389c7a3a61d9839c8bc50ddfada416a1d8f62d3d35dd2f66) |
| **2-of-3 Atomic Batch Spend** | Partial witness aggregation (`2/3`): locks `60 tADA` 30-day Linear Vesting + `40 tADA` Milestone Escrow + `1.5 tADA` `FeeTag` fee in **1 tx** | [`ecdd1cd6…2446`](https://preprod.cardanoscan.io/transaction/ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446) |
| AI Agent Card Deposit | Funded `ai-agent-card` (1-of-1) with `200 tADA` | [`47827a82…bdb8`](https://preprod.cardanoscan.io/transaction/47827a824c20bcfd10dc5bee7c938f36e0f8e0eeca44747cfc55dc21b758bdb8) |
| **AI Agent Card Guardrailed Spend** | Autonomous 1-of-1 spend (`15 tADA` to allowlisted vendor + `1.5 tADA` `FeeTag` fee) checked by `spendingLimit` + `allowList` + `protocol_fee_guard` | [`403ec887…a23d`](https://preprod.cardanoscan.io/transaction/403ec887843d9099127f282bdbf0b09e279bb6a5bfcfd4eaf2e45ca41c48a23d) |
| **5-Guardrail Spend via CIP-33** | `ai-agent-card-full`: deposit `50 tADA`, then `5 tADA` to the allowlisted vendor + `1.5 tADA` fee, checked by all 5 rules + `protocol_fee_guard` from reference scripts. Mint `1,456 B`, spend `1,656 B` (inline: ~20 KB, over the 16,384 B limit) | Deposit: [`636db88c…598a`](https://preprod.cardanoscan.io/transaction/636db88c3706ca999868427439ebbd45386a0edd89da9725cd52f6e9809c598a)<br>Spend: [`aa821ff7…fa30`](https://preprod.cardanoscan.io/transaction/aa821ff72317114213e97eae7b7029909509ae24f31d9deb91a7db766bd2fa30) |
| **Linear Vesting `Claim`** | Beneficiary claimed `15 tADA` vested payroll stream live on Preprod | Lock: [`7f43855c…42a0`](https://preprod.cardanoscan.io/transaction/7f43855cf91a01a249fbc2022c10ee21a456e9b0610a1b0e5f945c4b649542a0)<br>Claim: [`e988eb07…4cc4`](https://preprod.cardanoscan.io/transaction/e988eb0796378b7c52bb03f5112b136f20702b92c4646d69ae1b160052094cc4) |
| **Hardened `milestone_escrow` Lock + `Approve`** | Post-L1/L2 fix build: locked `20 tADA`, approved `18.5 tADA` to contractor + `1.5 tADA` protocol fee (`EscrowPayoutTag`) | Lock: [`663036a2…a527`](https://preprod.cardanoscan.io/transaction/663036a2346916368d3d516ec48df1df0e3789ddb010fcbaed86dc5549c2a527)<br>Approve: [`66b39efb…65d1`](https://preprod.cardanoscan.io/transaction/66b39efbb5e62a8b597d979744f3ad33a5b757a24393f84ec926c564503e65d1) |
| **Escape Hatch: `Refund` While Paused** | Paused `ProtocolSettings` (`paused=true`), proved `milestone_escrow.Refund` still releases `12 tADA` after deadline, then unpaused | Pause: [`5e5fd3fa…7221`](https://preprod.cardanoscan.io/transaction/5e5fd3fa6248a94d788fdc928d707b47bb3da2b8355bf8a44c166821972b7221)<br>Refund: [`34175008…a784`](https://preprod.cardanoscan.io/transaction/34175008c419023b9246d67db5b6dae448040a5a456f9120b30153d45fc4a784)<br>Unpause: [`649d07b5…424f`](https://preprod.cardanoscan.io/transaction/649d07b51218faf575ebd705201eb71a5432cd40a3a70dcc9083da164d2b424f) |

> **Cardano L1 Note:** Registering all 5 `contracts-library` guardrails + Smart Wallet + `protocol_fee_guard` inline totals `20,013 bytes` (exceeding Cardano's `16,384`-byte tx limit). Our Preprod AI Agent Card enforces an L1-safe inline profile (`<= 2` extra rules + `protocol_fee_guard` = `13,856 bytes`); full 5-rule stacks are **done** via CIP-33 reference scripts (`ai-agent-card-full`: mint `1,456 B`, spend `1,656 B`; spec §5.2.1).

---

## Quick Start

Prerequisites: [`just`](https://just.systems), [Aiken](https://aiken-lang.org) `v1.1.24`, Node 22, Rust (for `api-rust`), and [Yaci DevKit](https://devkit.yaci.xyz) (for local E2E). A ready-to-run dev container (`compose.yaml` + `.devcontainer/Dockerfile`) bundles everything.

```bash
just build      # Compiles Aiken -> blueprint/plutus.json, then builds off-chain MeshJS (~1–2 min after npm install)
just test       # Builds blueprint + 98 Aiken tests + 46 off-chain Vitest (incl. 2 Yaci DevKit E2E suites) (~7 min with devnet)
just attack     # Runs only the adversarial Aiken test suite (63 fail_* double-satisfaction, fee bypass, CIP-69, pause)
just mutate     # Runs Aiken mutation testing in an isolated sandbox (27/27 non-equivalent mutants killed, 100%)
just benchmark  # Prints Plutus V3 script sizes & L1 16 KB inline vs CIP-33 tx budget table
just -f off-chain/Justfile check-preprod  # Verifies 0 drift between blueprint/plutus.json and Preprod addresses
just api        # Runs Rust/Axum multisig & audit API on :8080 (copy api-rust/.env.example -> .env)
just frontend   # Runs React/Vite PWA against preprod on :5173 (copy front-react-vite/.env.example -> .env)
```

- Root [`.env.example`](.env.example) documents the `cardano-init` seam; each component (`off-chain/`, `api-rust/`, `front-react-vite/`) also ships its own `.env.example` for custom provider keys. Cloud deployment: [`DEPLOY.md`](DEPLOY.md).

---

## How It Uses the Tools

- **`cardano-init`:** First commit (`db6371f`) generated with `cardano-init 0.6.1 --contracts-library`. Preserves the `blueprint/plutus.json` and `.env` seams and replaces the gift-card example cleanly.
- **`ContractsLibrary v0.2.0`** (`contracts-library-aiken` + `@contracts-library/meshjs` pinned together):

| Library Primitive | Mode | How Citax Vault Uses It |
|---|---|---|
| `Settings` | **Use & Compose** | Stores both global `ProtocolSettings` (`fee_bps`, `min_fee`, `fee_collector`, `pause_protocol`) and per-vault `WalletConfig` (members & threshold). |
| `Smart Wallet` + `withdraw-0` rules | **Use & Compose** | Powers both M-of-N Main Treasuries and 1-of-1 AI Agent Cards, composing built-in `spendingLimit` / `allowList` with our custom `protocol_fee_guard`. |
| `Linear Vesting` | **Use** | Unmodified streaming payroll contract funded atomically from the treasury (up to 25 streams in 1 multisig tx). |

---

## Security & Verification

**177 automated tests** across all 4 stacks (CI green in [`.github/workflows/ci.yml`](.github/workflows/ci.yml)): **98 Aiken tests** (88 unit + 10 property/fuzz = **1,088 checks**, 0 warnings, **27/27 non-equivalent mutants killed via `just mutate`**), **46 off-chain Vitest** (44 unit + 2 Yaci DevKit E2E suites: the full flow and an adversarial suite), **10 Rust Cargo tests**, **23 frontend + Worker Vitest**, and **0 `oxlint` warnings**. Live deployment QA log: [`docs/QA.md`](docs/QA.md) (`11/11 PASS`). CI also type-checks every test file.

- **Anti-Double-Satisfaction:** Tagged `FeeTag` and `EscrowPayoutTag` inline datums bound to exact vault token / spent `OutputReference` (including `payee == fee_collector` hardening).
- **Authenticated Settings & Fee Ceiling:** `settings_policy` and `settings_token_name` are compile-time parameters; `fee_bps` has an immutable `<= 500` (5%) hard cap.
- **CIP-69 `publish` Guard:** Blocks unregistering `protocol_fee_guard` during a `Spend` tx.
- **Pause-Immune Escape Hatch:** `milestone_escrow.Refund` remains open after `deadline` even when `pause_protocol == True`.

### Guarantees vs. Non-Guarantees

| Enforced On-Chain (Guarantees) | Explicit Trust Boundaries (Non-Guarantees) |
|---|---|
| No vault spend or escrow approval without exact tagged fee & verified `ProtocolSettings` NFT (`fee_bps <= 500`). | `ContractsLibrary v0.2.0` is an unaudited pre-release preview — **Preprod / hackathon only** until audited. |
| AI Agent Cards cannot exceed `spendingLimit`, pay outside `allowList`, or strip `protocol_fee_guard`. | Compromising a vault's own `UpdatePermissions` admin threshold compromises that vault's rules. |
| `milestone_escrow.Refund` always recovers locked funds after `deadline`, even if protocol is paused or UTxO is malformed. | `api-rust` is a convenience CBOR coordinator (holds zero keys); co-signers must verify outputs in CIP-30 before signing. |
| All 3 vault presets fit within Cardano L1's `16 KB` tx limit (`MAX_INLINE_EXTRA_RULES = 2`); all 5 guardrails fit via CIP-33 reference scripts. | Reference scripts lock their min-UTxO (~85 tADA per 5-rule vault) for good at an unspendable address; the front presets still use the inline profile. |

Full threat model & test-to-attack matrix: [`SECURITY.md`](SECURITY.md) · Protocol spec: [`spec/citax-vault.md`](spec/citax-vault.md) · Business pitch: [`pitch/Pitch.md`](pitch/Pitch.md) / [`pitch/Pitch.pdf`](pitch/Pitch.pdf) · DevEx friction log: [`FEEDBACK.md`](FEEDBACK.md).

---

## Repository Layout

| Path | Contents |
|---|---|
| `on-chain/` | Aiken Plutus V3 validators (`protocol_fee_guard.ak`, `milestone_escrow.ak`), helpers, 98 tests (1,088 checks) & `mutate.py` (27/27 killed) |
| `off-chain/` | Browser-safe MeshJS v2 builders, CLI, 44 Vitest unit tests & 2 Yaci DevKit E2E suites |
| `api-rust/` | Axum 0.8 multisig coordinator (`recipients[]` batch), `/vaults/{id}/agent-simulate`, `/audit/:id`, Web Push & 10 tests |
| `front-react-vite/` | React 19 + Vite 8 PWA Bento dashboard, CIP-30, 3 L1-safe presets, Pre-Flight simulator, Batch Payroll & AI Sandbox |
| `devnet/` | Yaci DevKit local integration harness |
| `spec/` · `pitch/` · `FEEDBACK.md` · `DEPLOY.md` | Protocol spec, VC pitch deck PDF, DevEx friction log, and Cloudflare deploy guide |

## Pre-Existing Code & How AI Was Used

- **Third-party / scaffold:** `cardano-init 0.6.1` scaffold (`db6371f`), `ContractsLibrary v0.2.0` (`Settings`, `Smart Wallet`, `Linear Vesting`), `MeshJS v2.0.1`, `Aiken stdlib` / `fuzz`, React + Vite + Axum.
- **Built during the hackathon:** Custom validators (`protocol_fee_guard.ak`, `milestone_escrow.ak`), 98 tests & mutation testing, `off-chain/` Citax SDK & E2E, `api-rust/` multisig & AI sandbox API, and `front-react-vite/` PWA.
- **AI transparency:** Built with Antigravity and Claude Code anchored to `AGENTS.md` and `spec/citax-vault.md`. Every security invariant and L1 constraint was verified by humans against failing/attack tests and live Preprod transactions — details in [`FEEDBACK.md`](FEEDBACK.md).

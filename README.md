# Citax Vault

**Programmable Multisig Treasury, Business Smart Accounts, Linear Payroll, and Milestone Escrow on Cardano.**

Built by team **Citax** for the **Cardano DevX Hackathon** (December 10–13, 2026) — *"Build DeFi on Cardano"*.

## What Citax Vault solves

Cardano scored **43.8/100** in *Multisig & Treasury* and **50.0/100** in *Wallets / Smart Accounts* in the AlphaGrowth Cardano PRIME audit. Project Catalyst teams, DAOs, and startups still hold funds in single-key wallets or basic multisigs with manual CBOR coordination and spreadsheets for reporting.

Citax Vault brings **Safe + Sablier** natively to Cardano's eUTxO model:

- **Main Treasury (M-of-N):** Shared vault with sequential partial signing (`wallet.signTx(cbor, true)`) coordinated via `api-rust`, plus atomic funding of multiple `Vesting` payroll streams and `milestone_escrow` deliverables in a single transaction.
- **Operating Smart Accounts (1-of-1 with on-chain guardrails):** Delegated corporate/operator cards governed by `withdraw-0` rules (per-tx limit, rolling period limit, cooldown window, recipient allowlist, fee cap, and `protocol_fee_guard`) controlled solely by the company admin.
- **Proof-of-Treasury (`/audit/:vaultId`):** Public read-only portal showing live rules, active payroll streams, milestone hashes, and Preprod Cardanoscan links.

## Team

| Member | Focus |
|---|---|
| **Matías Giménez** | `api-rust` multisig coordinator, frontend PWA & DevEx |
| **Valentín Nolasco** | Protocol specification & Aiken on-chain validators (`protocol_fee_guard`, `milestone_escrow`) |
| **Facundo Nicolás Triberti** | Off-chain MeshJS library, CLI, devnet E2E, CI & frontend integration |

## Preprod Deployment (Live & Verified)

All contracts, vaults, and live demo flows are deployed and confirmed on **Cardano Preprod** (persisted in [`off-chain/deployments/preprod.json`](off-chain/deployments/preprod.json)):

### Contracts & Vaults

| Component | Script Address / Policy ID | Launch / Mint Tx |
|---|---|---|
| `ProtocolSettings` (Global: `50 bps`, `1.5 ADA` min, `paused=false`) | Addr: `addr_test1wzl7k5kv2xpjxepl3jcjw0gm0tx4upw5vf3fasd4z8j9p8czvfvem`<br>NFT Policy: `bfeb52cc518323643f8cb1273d1b7acd5e05d462629ec1b511e4509f` | [`9bcb3ef0…3068`](https://preprod.cardanoscan.io/transaction/9bcb3ef0a55710dd2908b645300d2a271675ed7cf429a02e8e23ef6df9333068) |
| `milestone_escrow` (Plutus V3) | Addr: `addr_test1wp02gra4zp3z532uswsplna3khzdz3w0wtt7pgy5rv20laqevtkjc`<br>Script Hash: `5ea40fb510622a455c83a01fcfb1b5c4d145cf72d7e0a0941b14fff4` | Parameterized by `ProtocolSettings` NFT. Deployed from the build before the L1/L2 escrow fixes (spec §6); redeploy pending. |
| `Linear Vesting` (ContractsLibrary v0.2.0) | Addr: `addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq` | Funded in [`ecdd1cd6…2446`](https://preprod.cardanoscan.io/transaction/ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446) |
| **Demo Main Treasury (`main-treasury`, 2-of-3)** — `400 ADA` live | Addr: `addr_test1wqx0e8e6xa7n3u9t84sy5mqyxqhwepqnpr7rezr6ekvj6ngs6gujr`<br>Wallet Policy: `0cfc9f3a377d38f0ab3d604a6c04302eec841308fc3c887acd992d4d`<br>`protocol_fee_guard`: `11045f6db09377101ca0da6b94d6008721daad7cde6ca86bc1e498f6` | Config: [`9c6e8774…9a18`](https://preprod.cardanoscan.io/transaction/9c6e877487873df5edd1078b261f564eafd5ae78f24732e5aef56e4f7f589a18)<br>Mint: [`06ff7c73…acaf`](https://preprod.cardanoscan.io/transaction/06ff7c73ab997f5e11c2d2f0efae50884435f9cdc9cab3474e104cc28acbacaf) |
| **Demo AI Agent Card (`ai-agent-card`, 1-of-1)** — `186.5 ADA` live (`spendingLimit < 100 ADA`, `allowList`, `protocol_fee_guard`) | Addr: `addr_test1wppkzqsk5fekfwfqxytza33snyue7uy3j6gvp4m63yj399q8wwflc`<br>Wallet Policy: `43610216a27364b92031162ec63099399f70919690c0d77a89251294`<br>`protocol_fee_guard`: `0b1d4492212c3a669cb59e5ae0661924b1204f63d421f06eecb3f0a5` | Config: [`972d3186…06db`](https://preprod.cardanoscan.io/transaction/972d3186e2de5bc6c048dcfefd384df73f94e40d40f250357fe34ef760d706db)<br>Mint: [`5cae7439…765c`](https://preprod.cardanoscan.io/transaction/5cae7439f48ece1f29f6e0441339f7141c574be822979073023db7d72b21765c) |

### Verified Live Demo Transactions on Preprod

| Flow | Details | Preprod Cardanoscan |
|---|---|---|
| Main Treasury Deposit | Funded `main-treasury` (2-of-3) with `500 tADA` | [`419cebe8…2f66`](https://preprod.cardanoscan.io/transaction/419cebe8e918d33c389c7a3a61d9839c8bc50ddfada416a1d8f62d3d35dd2f66) |
| **2-of-3 Atomic Batch Spend** | Partial witness aggregation (`2/3`): locks `60 tADA` 30-day Linear Vesting stream + `40 tADA` Milestone Escrow + `1.5 tADA` `FeeTag` fee in **1 tx** | [`ecdd1cd6…2446`](https://preprod.cardanoscan.io/transaction/ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446) |
| AI Agent Card Deposit | Funded `ai-agent-card` (1-of-1) with `200 tADA` | [`47827a82…bdb8`](https://preprod.cardanoscan.io/transaction/47827a824c20bcfd10dc5bee7c938f36e0f8e0eeca44747cfc55dc21b758bdb8) |
| **AI Agent Card Guardrailed Spend** | Autonomous 1-of-1 spend (`15 tADA` to allowlisted vendor + `1.5 tADA` `FeeTag` fee) verified by `spendingLimit` + `allowList` + `protocol_fee_guard` | [`403ec887…a23d`](https://preprod.cardanoscan.io/transaction/403ec887843d9099127f282bdbf0b09e279bb6a5bfcfd4eaf2e45ca41c48a23d) |
| **Milestone Escrow Lock** | Locked `20 tADA` deliverable escrow (`milestoneHash` SHA-256) | [`26fb333b…6e1a`](https://preprod.cardanoscan.io/transaction/26fb333b999818f623708dc4c98997ae6f5da8276c4b610c116df2e8f79b6e1a) |
| **Milestone Escrow Approve** | Released `18.5 tADA` to contractor + `1.5 tADA` protocol fee (both tagged with `EscrowPayoutTag`) | [`7dde5a0d…ca9a`](https://preprod.cardanoscan.io/transaction/7dde5a0dbd892ba6a8b73431b9d73ae76c1b0ab810af0c2928314d07313aca9a) |

> **Cardano L1 Engineering Note (Preprod Verified):** Registering all 5 `contracts-library` guardrails + Smart Wallet + `protocol_fee_guard` inline in a single transaction totals `20,013 bytes` (exceeding Cardano's `16,384`-byte max tx size without CIP-33 reference scripts). Our Preprod AI Agent Card uses the inline 3-script profile (`spendingLimit` + `allowList` + `protocol_fee_guard`, `13,856 bytes` total script size) with a `3 ADA` min-UTxO floor; deploying all 5 guardrails simultaneously is planned via CIP-33 reference scripts in v1.1.

## Quick Start

```bash
just build      # Compiles on-chain Aiken -> blueprint/plutus.json, then builds off-chain MeshJS
just test       # Builds blueprint + runs 93 Aiken tests + 24 off-chain unit tests + Yaci DevKit E2E
just api        # Runs Rust/Axum multisig & audit API on :8080 (copy api-rust/.env.example -> .env)
just frontend   # Runs React/Vite PWA against preprod (copy front-react-vite/.env.example -> .env)
```

- `front-react-vite/.env.example` supports `VITE_PROVIDER=blockfrost | demeter | koios` on `preprod`.
- A ready-to-run dev container (`compose.yaml` + `.devcontainer/Dockerfile`) bundles `just`, `aiken v1.1.24`, Node 22, Rust, and `yaci-devkit 0.12.0` for local E2E testing.

## Architecture & Security

```text
front-react-vite (React + Vite PWA + CIP-30)
   ├── builds & signs txs via off-chain (MeshJS v2 + @contracts-library/meshjs 0.2.0)
   └── coordinates M-of-N partial signatures & /audit/:id via api-rust (Axum)
           │
           ▼
Cardano (Yaci DevKit / Preprod)
   ├── ContractsLibrary v0.2.0 (Use & Compose): Settings · Smart Wallet (+ withdraw-0 rules) · Linear Vesting
   └── Custom Aiken v1.1.24 (Plutus V3): protocol_fee_guard · milestone_escrow
```

Key security invariants verified by 93 unit, adversarial and property Aiken tests (`just test-on-chain`) and full devnet E2E (`just test`):

- **Anti-Double-Satisfaction:** `protocol_fee_guard` tags fee outputs with `InlineDatum(FeeTag { wallet, wallet_token_name })`; `milestone_escrow` tags payout & fee outputs with `InlineDatum(EscrowPayoutTag { escrow_ref })`.
- **Authenticated Settings:** `settings_policy` and `settings_token_name` are compile-time validator parameters, never read from untrusted datums.
- **Hard Fee Cap:** On-chain cap `0 <= fee_bps <= 500` (max 5%; default `0.50%` with `1.5 ADA` min-UTxO floor).
- **CIP-69 `publish` Guard:** Prevents unregistering `protocol_fee_guard` during a `Spend` transaction.
- **Escape Hatch:** `milestone_escrow.Refund` verifies `finite_lower_bound >= deadline` and remains available even if `pause_protocol == True`, so user funds can never be trapped by an admin pause.

See the full protocol specification in [spec/citax-vault.md](spec/citax-vault.md).

## Repository Layout

| Directory | Contents |
|---|---|
| `on-chain/` | Aiken validators (`protocol_fee_guard.ak`, `milestone_escrow.ak`), helpers, and 93 unit, attack and property tests |
| `off-chain/` | Browser-safe MeshJS v2 builders, CLI deploy tool, Vitest unit suite, and Yaci DevKit E2E |
| `api-rust/` | Rust/Axum multisig proposal coordinator (with batch `recipients[]`), `/vaults/{id}/agent-simulate`, `/audit/:vault_id`, Web Push, and 7 unit tests |
| `front-react-vite/` | React + Vite PWA virtual wallet with CIP-30, 3 presets, Pre-Flight simulator, Batch Payroll (`Lote 1 firma`), AI Agent Sandbox, and `/audit/:id` |
| `devnet/` | Yaci DevKit local integration harness |
| `blueprint/` | Generated CIP-57 Plutus blueprint (`plutus.json`, built by `just build`) |
| `spec/` | Protocol specification ([`spec/citax-vault.md`](spec/citax-vault.md)) |
| `pitch/` | Business phase pitch script and unit economics ([`pitch/Pitch.md`](pitch/Pitch.md)) |

## Pre-existing vs Built During the Hackathon

- **Pre-existing / Third-party:**
  - Initial project scaffold generated with `cardano-init 0.6.1` (commit `db6371f`).
  - Precompiled `Settings`, `Smart Wallet` (+ built-in `withdraw-0` rules), and `Linear Vesting` modules from IOG's `ContractsLibrary v0.2.0` (`input-output-hk/contracts-library-aiken` & `@contracts-library/meshjs`).
  - Vite React TypeScript starter template (`front-react-vite`).
- **Built during the hackathon (new code):**
  - Custom Aiken validators `protocol_fee_guard.ak` and `milestone_escrow.ak`, `protocol_settings.ak` helpers, and 22 security tests (replacing the `giftcard` example completely).
  - Full `off-chain/` Citax Vault library (`protocol-settings.ts`, `vault.ts`, `payroll.ts`, `escrow.ts`, `cli.ts`), 21 Vitest unit tests, Yaci DevKit E2E suite, and GitHub Actions CI.
  - Complete `api-rust/` multisig coordinator (with batch `recipients[]` validation), AI Agent Sandbox (`/vaults/{id}/agent-simulate`), atomic JSON store, `/audit/:vault_id`, Web Push endpoints, and 7 unit tests.
  - Complete `front-react-vite/` PWA interface, Pre-Flight policy simulator, 3 corporate presets, Atomic Batch Payroll (`Lote 1 firma`), AI Agent Sandbox, and public transparency portal.

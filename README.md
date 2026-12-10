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

## Preprod Deployment

| Component | Script Address / Policy ID | Tx Hash |
|---|---|---|
| `ProtocolSettings` (Global) | _(pending `T-3.4` preprod deploy)_ | |
| `protocol_fee_guard` | _(pending `T-3.4` preprod deploy)_ | |
| `milestone_escrow` | _(pending `T-3.4` preprod deploy)_ | |
| Demo Main Treasury (2-of-3) | _(pending `T-3.4` preprod deploy)_ | |
| Demo Operating Smart Account (1-of-1) | _(pending `T-3.4` preprod deploy)_ | |

## Quick Start

```bash
just build      # Compiles on-chain Aiken -> blueprint/plutus.json, then builds off-chain MeshJS
just test       # Builds blueprint + runs 22 Aiken checks + 17 off-chain unit tests + Yaci DevKit E2E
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

Key security invariants verified by 22 unit/adversarial Aiken tests (`just test-on-chain`) and full devnet E2E (`just test`):

- **Anti-Double-Satisfaction:** `protocol_fee_guard` tags fee outputs with `InlineDatum(FeeTag { wallet_policy, wallet_token_name })`; `milestone_escrow` tags payout & fee outputs with `InlineDatum(EscrowPayoutTag { escrow_ref })`.
- **Authenticated Settings:** `settings_policy` and `settings_token_name` are compile-time validator parameters, never read from untrusted datums.
- **Hard Fee Cap:** On-chain cap `0 <= fee_bps <= 500` (max 5%; default `0.50%` with `1.5 ADA` min-UTxO floor).
- **CIP-69 `publish` Guard:** Prevents unregistering `protocol_fee_guard` during a `Spend` transaction.
- **Escape Hatch:** `milestone_escrow.Refund` verifies `finite_lower_bound >= deadline` and remains available even if `pause_protocol == True`, so user funds can never be trapped by an admin pause.

See the full protocol specification in [spec/citax-vault.md](spec/citax-vault.md).

## Repository Layout

| Directory | Contents |
|---|---|
| `on-chain/` | Aiken validators (`protocol_fee_guard.ak`, `milestone_escrow.ak`), helpers, and 22 unit/security tests |
| `off-chain/` | Browser-safe MeshJS v2 builders, CLI deploy tool, Vitest unit suite, and Yaci DevKit E2E |
| `api-rust/` | Rust/Axum multisig proposal coordinator, `/audit/:vault_id`, and Web Push subscriptions |
| `front-react-vite/` | React + Vite PWA virtual wallet with CIP-30, 3 presets, Pre-Flight simulator, and `/audit/:id` |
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
  - Full `off-chain/` Citax Vault library (`protocol-settings.ts`, `vault.ts`, `payroll.ts`, `escrow.ts`, `cli.ts`), 17 Vitest unit tests, Yaci DevKit E2E suite, and GitHub Actions CI.
  - Complete `api-rust/` multisig coordinator, atomic JSON store, `/audit/:vault_id`, and push subscription endpoints.
  - Complete `front-react-vite/` PWA interface, Pre-Flight policy simulator, 3 corporate presets, and public transparency portal.

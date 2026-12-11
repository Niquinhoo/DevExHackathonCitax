# Citax Vault — Business Pitch Deck Script (English)

> 5-minute VC-oriented presentation + Q&A prep + DevEx Feedback for the **Cardano DevX Hackathon Business Phase** (Dec 15, 2026).  
> Visual deck exported to [`pitch/Pitch.pdf`](./Pitch.pdf).

---

## Slide 1 — Title & Hook (15 s)
**Citax Vault**  
*Programmable Multisig Treasury, Business Smart Accounts & Streaming Payroll on Cardano.*

> "Safe holds over \$100B on EVM and Sablier streams payroll for hundreds of crypto teams. On Cardano, organizations still rely on single-key wallets and spreadsheets. We built **Citax Vault** to close that exact gap natively on eUTxO."

---

## Slide 2 — The Problem & Market Gap (35 s)
- **AlphaGrowth Cardano PRIME Audit:** Cardano DeFi scored **51.3 / 100**, exposing two glaring institutional gaps:
  - **Multisig & Treasury: 43.8 / 100** (Domain 3)
  - **Business Smart Accounts / Wallets: 50.0 / 100** (Domain 4)
- **Real, Measurable Demand — Project Catalyst:**
  - Through **Fund 14**, Project Catalyst has funded **~2,221 proposals** and awarded **200M+ ADA (~\$159M+ USD)**.
  - Recent cadence: **Fund 12** (258 funded / ~1,205 submitted), **Fund 13** (199 funded / ~1,639 submitted), **Fund 14** (131 funded / ~1,283 submitted — **18.59M ADA** allocated, **6.31M ADA** still milestone-bound across active projects).
- **The Pain Today:**
  - Funded teams hold grant ADA in a single founder's wallet (single point of failure) or trade raw CBOR files over Discord for basic multisig.
  - Giving operational budget to an employee, contractor, or **AI Agent** is all-or-nothing — standard wallets lack programmable on-chain spending guardrails.
  - Community accountability for Catalyst milestones lives in static spreadsheets instead of live, verifiable on-chain proofs.

---

## Slide 3 — The Solution & eUTxO Innovations (45 s)
**Citax Vault** is a non-custodial, two-tier corporate treasury PWA built natively on Cardano's eUTxO model:

1. **Main Treasury (M-of-N Multisig):** Shared corporate vault with PR-style partial signing (`wallet.signTx(cbor, true)`) coordinated off-chain by our Rust API — zero private keys ever touch our servers.
2. **Operating Smart Accounts & AI Agent Budget Cards (1-of-1):** Autonomous spending under strict on-chain `withdraw-0` guardrails (per-tx cap, allowlist, rolling period cap, cooldown) that only the company admin can modify — plus a live **AI Agent Attack Sandbox** proving malicious overspend or unauthorized recipients are rejected on-chain.
3. **eUTxO Superpower — Atomic Multi-Recipient Batch Payroll (1 Signature for N Recipients):** One single transaction and one M-of-N signature round spends from the treasury, pays the protocol fee once, and funds up to **25 linear `Vesting` payroll streams or contractor payouts** in parallel (>75% less multisig friction than EVM).
4. **UX & Public Transparency:** 1-click L1-safe presets, a client-side **Pre-Flight Policy Simulator** before opening the wallet, and a public **Proof-of-Treasury (`/audit/:vaultId`)** portal for Catalyst voters and investors.

---

## Slide 4 — Live Demo Flow on Cardano Preprod (90 s)
*(90-second backup screen recording ready alongside live Preprod dApp.)*

1. **Onboarding & L1-Safe Presets (15 s):** Select *Catalyst Milestone Vault (2-of-3)* or *AI Agent Budget Card (1-of-1)*; inspect live byte-budget estimator (`< 16 KB` L1-safe) and active `withdraw-0` rules.
2. **Pre-Flight Policy & AI Attack Sandbox (20 s):** Attempt an overspend or non-allowlisted address → Pre-Flight simulator and on-chain `withdraw-0` guardrails reject it immediately; valid spend computes exact `0.50%` `FeeTag` fee (`1.5 ADA` min-UTxO floor).
3. **Multisig Approval & Atomic Execution (30 s):** Founder 1 proposes & signs partially (`1/2`) → Founder 2 co-signs in the PR inbox (`2/2`) → submits to **Cardano Preprod** → verify live tx on **Preprod Cardanoscan**.
4. **Streaming Payroll Claim & Public Audit (25 s):** Show live ticking `Vesting` claim + hardened `milestone_escrow` approve/refund escape hatch, then open `/audit/:vaultId` showing transparent on-chain treasury proof.

---

## Slide 5 — Architecture, Security & Real Cardano L1 Engineering (60 s)
- **Built with `cardano-init`:** Clean interface contract (`blueprint/plutus.json` + `.env`), reproducible `just build`, `just test`, `just api`, `just frontend`.
- **Genuine `ContractsLibrary v0.2.0` Composition (Use & Compose):**
  - Reuses precompiled `Settings` (both global `ProtocolSettings` and per-vault `WalletConfig`), `Smart Wallet` (+ built-in `withdraw-0` rules), and `Linear Vesting`.
  - Adds **two custom Plutus V3 Aiken validators**:
    1. `protocol_fee_guard` (`withdraw` + CIP-69 `publish`) — enforces global pause and `0.50%` protocol fee (`1.5 ADA` min-UTxO floor, immutable `5%` hard cap).
    2. `milestone_escrow` (`spend`) — pluggable `Credential` (`payer` / `arbiter`), exact locked-value check, `payee == fee_collector` hardening, and **pause-immune `Refund` escape hatch** after `deadline`.
- **Verification & Real L1 Findings:**
  - **124 automated tests** across all stacks: **93 Aiken tests** (83 unit + 10 property/fuzz = **1,083 checks**, 0 warnings), **24 off-chain Vitest + Yaci DevKit E2E**, **7 Rust Cargo tests**, and **0 `oxlint` warnings** in CI.
  - **16 KB L1 Tx Size Discovery:** Registering `Smart Wallet` + `protocol_fee_guard` + all 5 rules inline reached `20,013 bytes` (`TX_TOO_LARGE > 16,384 B`). We engineered an L1-safe inline profile (`<= 2` extra rules + `protocol_fee_guard` = `13,856 bytes`, verified live on Preprod), with **CIP-33 Reference Scripts** planned for Q1 2027 to unlock 5+ simultaneous rules.

---

## Slide 6 — Business Model & Unit Economics (60 s)
Citax Vault requires **zero initial TVL/liquidity bootstrapping** and **zero custody license** (100% non-custodial software). It monetizes from Day 1 with the first paying team.

### Dual Revenue Model
1. **On-Chain Protocol Fee (Enforced in Smart Contracts):** `0.50%` (`50 bps`, min `1.5 ADA`, hard-capped at `5%`) automatically routed via `protocol_fee_guard` and `milestone_escrow` on treasury outflows and milestone approvals.
2. **B2B SaaS Subscription (Off-Chain):**
   - **Starter (Free):** 1 Main Treasury, up to 3 signers, public `/audit` portal.
   - **Pro (\$79 / month):** Unlimited Operating Smart Accounts & AI Agent Cards, advanced guardrails, atomic batch payroll, accounting CSV exports, push notifications.

### Unit Economics (Conservative vs. Target — Year 1)

| Metric | Conservative (25 teams) | Target (150 teams) |
|---|---:|---:|
| Active Catalyst / DAO / Startup treasuries | 25 | 150 |
| Avg monthly treasury outflow per team | \$12,000 | \$25,000 |
| Monthly on-chain fee volume (`0.50%`) | \$1,500 / mo | \$18,750 / mo |
| Pro SaaS subscribers (\$79/mo, 60% conversion) | \$1,185 / mo (15 teams) | \$7,110 / mo (90 teams) |
| **Total Monthly Revenue (MRR)** | **\$2,685 / mo** | **\$25,860 / mo** |
| **Annualized Revenue (ARR)** | **\$32,220 / yr** | **\$310,320 / yr** |
| Infra cost (Demeter/Blockfrost + Rust API + Hosting) | ~\$150 / mo | ~\$500 / mo |

- **Breakeven:** Just **2 Pro teams** or **\$30,000/mo** in protocol outflow covers full infrastructure costs.
- **Audit funding:** External Aiken audit (~USD 15k–25k) funded via Project Catalyst / Cardano Foundation mainnet grant and paid back within 6–9 months under the conservative scenario.

---

## Slide 7 — Roadmap & Team (30 s)
- **Dec 2026 (Done — Hackathon):** Full MVP **live on Cardano `preprod` + Cloudflare Workers** (`https://citax-front.nicotrib699.workers.dev`), **18+ confirmed txs (100% of redeemers verified live)**: `ProtocolSettings`, 2-of-3 Treasury, Atomic Batch Payroll+Escrow (`ecdd1cd6`), 1-of-1 AI Agent Card (`403ec887`), `Vesting Claim` (`e988eb07`), Hardened `milestone_escrow` (`4995766f…0dec`) Approve (`66b39efb`) & Escape Hatch `Refund` while paused (`34175008`), **124 automated tests (1,083 Aiken checks)**, `SECURITY.md`, `FEEDBACK.md`, Rust multisig & AI Sandbox API, PWA Bento Dashboard with CSV export.
- **Q1 2027:** Independent Aiken audit of `protocol_fee_guard` and `milestone_escrow`, **CIP-33 Reference Scripts** (enabling 5+ simultaneous `withdraw-0` rules under the 16 KB L1 cap), native token fee support, hardware wallet (Ledger/Trezor) testing.
- **Q2 2027:** Cardano **Mainnet launch** onboarding the first 10 Project Catalyst Fund teams + DAO governance adapter (`ContractsLibrary DAO` credential as vault admin).

**Team Citax:** Matías Giménez (Rust API & PWA), Valentín Nolasco (Spec & Aiken Validators), Facundo Nicolás Triberti (MeshJS Off-chain, Devnet E2E & Integration).

> *"Citax Vault turns Cardano's eUTxO model into the safest, cleanest corporate treasury in Web3 — monetizing from the very first team."*

---

## Judge Q&A Prep

1. **Why compose `ContractsLibrary` instead of writing one monolithic validator?**  
   Reusing `Smart Wallet`, `Settings`, and `Vesting` avoids reinventing audited primitives while isolating our custom business logic into two small, auditable Plutus V3 scripts (`protocol_fee_guard` and `milestone_escrow`).
2. **How do you prevent double satisfaction?**  
   Every vault fee output must carry `InlineDatum(FeeTag { wallet, wallet_token_name })`, and every escrow payout/fee must carry `InlineDatum(EscrowPayoutTag { escrow_ref })` bound to the exact spent `OutputReference`. When `payee == fee_collector`, `milestone_escrow` explicitly validates the combined `net + fee` amount.
3. **What if the protocol admin key is compromised and pauses the protocol or raises fees to 100%?**  
   Two immutable on-chain mitigations: (a) `fee_bps` has a hardcoded `<= 500` (5%) ceiling checked in both validators, and (b) `milestone_escrow.Refund` bypasses `pause_protocol` once `deadline` passes so funds can never be trapped.
4. **How do you handle the 16 KB Cardano L1 transaction size limit with multiple rules?**  
   Inline registration works cleanly up to 2 extra rules + `protocol_fee_guard` (`13,856 bytes`, verified live on Preprod), enforced in both our off-chain SDK and UI estimator. Full 5+ rule stacks are solved in Q1 2027 via **CIP-33 Reference Scripts**.
5. **How do you handle UTxO contention as teams grow?**  
   Main Treasuries execute low-frequency governance spends; daily operations run in isolated **1-of-1 Operating Smart Accounts / AI Agent Cards** with independent UTxOs. Atomic batch payroll outputs N independent `Vesting` UTxOs in one tx so employees claim in parallel with zero contention.
6. **Where do the first customers come from?**  
   Direct outreach to funded **Project Catalyst** teams (131–258 newly funded teams per round with mandatory milestone accountability) plus Cardano DAOs and dev agencies.

---

## DevEx Feedback Summary (`cardano-init` & `ContractsLibrary v0.2.0`)
*(Full 8-item friction log with time lost and suggestions published in [`FEEDBACK.md`](../FEEDBACK.md) — concise summary ready for the Final Submission Survey)*

- **What worked great:**
  - `cardano-init` delivered an immediately composable monorepo (`blueprint/plutus.json` + `.env` seam + `Justfile`), letting a 3-person team work in parallel across Aiken, MeshJS, Rust, and React without glue code.
  - `ContractsLibrary v0.2.0`'s `Smart Wallet` + `withdraw-0` architecture made custom rule composition (`protocol_fee_guard`) clean and idiomatic.
  - Yaci DevKit integration caught real L1 serialization bugs (`data_hash` on inline datums, 16 KB tx limit) before hitting Preprod.
- **Concrete friction points & suggestions for v0.3+:**
  1. **Typed vs. Untyped `Settings` docs:** `settingsTypedScript` silently expects a 1-field `Constr(0, [_])` datum; multi-field settings (`WalletConfig`, `ProtocolSettings`) require untyped `settingsScript`. Documenting this prominently saves hours of debugging.
  2. **CIP-69 `publish` requirement on `withdraw-0` rules:** Custom `Smart Wallet` rules must implement both `withdraw` and `publish` (`reference_withdraw` / `reference_publish`); a starter template in `contracts-library-aiken` would prevent first-time registration failures.
  3. **CIP-33 Reference Script helper in `@contracts-library/meshjs`:** Registering 3+ inline rules hits Cardano's 16 KB L1 tx limit (`20,013 B` for 5 rules). First-class CIP-33 reference-script deployment helpers in `@contracts-library/meshjs` would unlock full multi-rule Smart Accounts out of the box.
  4. **Windows + WSL ergonomics in `cardano-init`:** `just` recipes assuming POSIX shell need minor tweaks on Windows; documenting a WSL/PowerShell note or adding cross-platform guards improves first-hour onboarding.

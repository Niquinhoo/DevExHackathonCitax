# Citax Vault — Business Pitch Deck Script (English)

> 5-minute VC-oriented presentation + Q&A prep for the **Cardano DevX Hackathon Business Phase** (Dec 15, 2026).  
> Export slides from this script into `pitch/Pitch.pdf`.

---

## Slide 1 — Title & Hook (15 s)
**Citax Vault**  
*Programmable Multisig Treasury, Business Smart Accounts & Streaming Payroll on Cardano.*

> "Safe holds over \$100B on EVM and Sablier streams payroll for hundreds of crypto teams. On Cardano, organizations still rely on single-key wallets and spreadsheets. We built **Citax Vault** to close that exact gap natively on eUTxO."

---

## Slide 2 — The Problem & Market Gap (35 s)
- **AlphaGrowth Cardano PRIME Audit:** Cardano DeFi scored **51.3 / 100**, with two glaring infrastructure gaps:
  - **Multisig & Treasury: 43.8 / 100**
  - **Business Smart Accounts / Wallets: 50.0 / 100**
- **Real pain today:**
  - **Project Catalyst** funds hundreds of teams every round. Most hold grant ADA in one founder's wallet (single point of failure) or wrestle with raw CBOR files for basic multisig.
  - Giving operational budget to an employee, contractor, or AI agent is all-or-nothing — there are no programmable spending limits on standard wallets.
  - Community accountability for Catalyst milestones happens in static spreadsheets instead of verifiable on-chain proofs.

---

## Slide 3 — The Solution & eUTxO Innovations (45 s)
**Citax Vault** is a non-custodial, two-tier corporate treasury PWA on Cardano:

1. **Main Treasury (M-of-N):** Shared vault with PR-style partial signing (`wallet.signTx(cbor, true)`) coordinated off-chain by our Rust API — zero private keys ever touch our servers.
2. **Operating Smart Accounts (1-of-1 Corporate Cards):** Autonomous spending under strict on-chain `withdraw-0` guardrails (per-tx limit, rolling period cap, cooldown window, recipient allowlist, fee cap) that only the company admin can modify.
3. **eUTxO Superpower — Atomic Multi-Output Funding:** One single transaction and one round of multisig signatures spends from the treasury, pays the protocol fee once, and funds multiple linear `Vesting` payroll streams and `milestone_escrow` contracts in parallel (>75% less multisig friction than EVM).
4. **UX & Transparency:** 1-click corporate presets, a client-side **Pre-Flight Policy Simulator** before opening the wallet, and a public **Proof-of-Treasury (`/audit/:vaultId`)** portal for Catalyst voters and investors.

---

## Slide 4 — Live Demo Flow on Cardano Preprod (90 s)
*(Have a 90-second backup screen recording ready.)*

1. **Onboarding (15 s):** Select *Catalyst Milestone Vault (2-of-3)* preset or *Employee Smart Card (1-of-1)*; inspect active `withdraw-0` rules.
2. **Pre-Flight Policy Check (20 s):** Attempt a spend above the per-tx cap → simulator blocks it immediately with exact rule feedback; adjust amount → passes with exact `0.50%` `FeeTag` fee calculation.
3. **Multisig Approval & Atomic Execution (30 s):** Founder 1 proposes & signs partially (`1/2`) → Founder 2 co-signs in the PR inbox (`2/2`) → submits to **Cardano Preprod** → verify live tx on **Preprod Cardanoscan**.
4. **Payroll Claim & Public Audit (25 s):** Show live ticking `Vesting` balance + `milestone_escrow` approval, then open `/audit/:vaultId` showing live transparent proof.

---

## Slide 5 — Architecture, Tooling & Security (60 s)
- **Built with `cardano-init`:** Clean interface contract (`blueprint/plutus.json` + `.env`), one-command `just build`, `just test`, `just api`, `just frontend`.
- **Genuine `ContractsLibrary v0.2.0` composition (Use & Compose):**
  - Reuses precompiled `Settings` (for both global `ProtocolSettings` and per-vault `WalletConfig`), `Smart Wallet` (+ built-in `withdraw-0` rules), and `Linear Vesting`.
  - Adds **two custom Plutus V3 Aiken validators**:
    1. `protocol_fee_guard` (`withdraw` + CIP-69 `publish`) — enforces global pause and `0.50%` protocol fee (`1.5 ADA` min-UTxO floor, hard `5%` on-chain cap).
    2. `milestone_escrow` (`spend`) — pluggable `Credential` (`payer` / `arbiter`), deadline enforcement, and **pause-immune `Refund` escape hatch**.
- **Security & Testing:**
  - **93 Aiken unit, adversarial & property tests** (double satisfaction with `FeeTag` / `EscrowPayoutTag`, fake Settings NFT, unauthorized rule deregistration during `Spend`, wrong validity bound, excessive fee cap).
  - **24 off-chain Vitest tests + full Yaci DevKit E2E test** + **7 Rust API tests** (124 automated tests total) + GitHub Actions CI + **11 live confirmed transactions on Cardano Preprod**.

---

## Slide 6 — Business Model & Path to Profitability (60 s)
Citax Vault requires **zero initial TVL/liquidity bootstrapping** and **zero custody license** (100% non-custodial software). It generates revenue from Day 1 with the first paying team.

### Dual Revenue Model
1. **On-Chain Protocol Fee (Enforced in Smart Contracts):** `0.50%` (`50 bps`, min `1.5 ADA`, hard-capped at `5%`) automatically routed via `protocol_fee_guard` and `milestone_escrow` on treasury outflows and milestone approvals.
2. **B2B SaaS Subscription (Off-Chain):**
   - **Starter (Free):** 1 Main Treasury, up to 3 signers, public `/audit` portal.
   - **Pro (\$79 / month):** Unlimited Operating Smart Accounts, advanced guardrails, batch payroll, accounting CSV exports, push notifications.

### Unit Economics (Conservative vs. Optimistic — Year 1)

| Metric | Conservative (25 teams) | Target / Optimistic (150 teams) |
|---|---:|---:|
| Active Catalyst / DAO / Startup treasuries | 25 | 150 |
| Avg monthly treasury outflow per team | \$12,000 | \$25,000 |
| Monthly on-chain fee volume (`0.50%`) | \$1,500 / mo | \$18,750 / mo |
| Pro SaaS subscribers (\$79/mo, 60% conversion) | \$1,185 / mo (15 teams) | \$7,110 / mo (90 teams) |
| **Total Monthly Revenue (MRR)** | **\$2,685 / mo** | **\$25,860 / mo** |
| **Annualized Revenue (ARR)** | **\$32,220 / yr** | **\$310,320 / yr** |
| Infra cost (Demeter/Blockfrost + Rust API + Hosting) | ~\$150 / mo | ~\$500 / mo |

- **Breakeven:** Just **2 Pro teams** or **\$30,000/mo** in protocol outflow covers full infrastructure costs.
- **Audit funding:** A dedicated external Aiken audit (~USD 15k–25k) is funded via Project Catalyst / Cardano Foundation mainnet grant and paid back within 6–9 months under the conservative scenario.

---

## Slide 7 — Roadmap & Team (30 s)
- **Dec 2026 (Done — Hackathon):** Full MVP live on Cardano `preprod` (11 confirmed txs: ProtocolSettings, 2-of-3 Treasury, Atomic Batch Payroll+Escrow, 1-of-1 AI Agent Card, Escrow Approve), 50 automated tests, Rust multisig & AI Agent Sandbox API, PWA frontend.
- **Q1 2027:** Independent Aiken audit of `protocol_fee_guard` and `milestone_escrow`, **CIP-33 reference scripts** (enabling all 5+ simultaneous guardrails under Cardano's 16 KB tx limit), native token fee support, hardware wallet (Ledger/Trezor) testing.
- **Q2 2027:** Cardano **Mainnet launch** onboarding first 10 Project Catalyst Fund teams + DAO governance adapter (`ContractsLibrary DAO` credential as vault admin).

**Team Citax:** Matías Giménez (Rust API & PWA), Valentín Nolasco (Spec & Aiken Validators), Facundo Nicolás Triberti (MeshJS Off-chain, Devnet E2E & Integration).

> *"Citax Vault turns Cardano's eUTxO model into the safest, cleanest corporate treasury in Web3 — monetizing from the very first team."*

---

## Judge Q&A Prep

1. **Why this validator architecture instead of one monolithic contract?**  
   Composing `ContractsLibrary`'s `Smart Wallet`, `Settings`, and `Vesting` avoids reinventing audited primitives while isolating our custom logic into two small, auditable Plutus V3 scripts (`protocol_fee_guard` and `milestone_escrow`).
2. **How do you prevent double satisfaction?**  
   Every fee output from a vault must carry `InlineDatum(FeeTag { wallet, wallet_token_name })`, and every escrow payout/fee must carry `InlineDatum(EscrowPayoutTag { escrow_ref })` referencing the exact spent UTxO.
3. **What if the protocol admin key is compromised and pauses the protocol or raises fees to 100%?**  
   Two hard on-chain mitigations: (a) `fee_bps` has an immutable `<= 500` (5%) cap checked in both validators, and (b) `milestone_escrow.Refund` bypasses `pause_protocol` once `deadline` passes so funds can never be trapped.
4. **How do you handle UTxO contention as teams grow?**  
   Main Treasuries process low-frequency governance spends; high-frequency daily operations are isolated into separate **Operating Smart Accounts (1-of-1)** per department/agent, each with its own independent state UTxO. And batch payroll creates N independent `Vesting` UTxOs in one tx, so employees claim in parallel with zero contention.
5. **Where do the first customers come from?**  
   Direct outreach to funded **Project Catalyst** proposals (publicly listed every round with immediate milestone accountability needs) plus Cardano DAOs and dev agencies.

---

## Material Checklist
- [ ] Export `pitch/Pitch.pdf` in English from this script
- [x] Attach live Preprod script addresses & tx hashes (`T-3.4` completed — see `README.md` and `off-chain/deployments/preprod.json`)
- [ ] Record 90-second backup demo video on Preprod

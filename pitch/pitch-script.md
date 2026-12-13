# Citax Vault — Oral Pitch Script & Judge Q&A (Business Phase · Dec 15, 2026)

> **Format:** 20-minute live call with judges (Always True, Cardano Foundation, TXpipe).  
> **Pacing:** **7 min 30 s** spoken pitch (aligned 1:1 with [`pitch/Pitch.pdf`](./Pitch.pdf), 8 slides) + **12 min 30 s** Q&A.  
> **Core Positioning Rule:** Do **not** pitch Citax Vault as *"an AI agent wallet"* — pitch it as **the missing institutional B2B treasury on Cardano (`Safe + Sablier + Milestone Escrow + AI Corporate Cards`) with on-chain revenue live today**.

---

## 1. Strategic Positioning (Why Citax Vault Wins)

1. **Problem with proven demand:** Directly targets the two institutional gaps in the AlphaGrowth Cardano PRIME audit — *Multisig & Treasury* (**43.8/100**) and *Business Smart Accounts* (**50.0/100**) — starting with **~2,221 Project Catalyst funded proposals (200M+ ADA)**.
2. **Deepest `ContractsLibrary v0.2.0` composition:** Composes **3 library primitives** (`Settings`, `Smart Wallet` + `withdraw-0` rules, `Linear Vesting`) with **2 custom Plutus V3 validators** (`protocol_fee_guard` + `milestone_escrow`), and solves the Cardano L1 `16,384 B` limit live on Preprod via **CIP-33 Reference Scripts** (`22,710 B` inline -> `1,656 B` spend, `-91.7%`).
3. **Revenue enforced on-chain from Day 1:** Unlike prototypes with hypothetical fees, `protocol_fee_guard` and `milestone_escrow` already collect `0.50%` (`50 bps`, `1.5 ADA` min, `5%` immutable cap) live on Cardano Preprod, paired with a `$79/mo` Pro SaaS tier that self-funds via Cardano's native ~3% liquid SPO staking.

---

## 2. Spoken Pitch — Slide by Slide (7 min 30 s)

### Slide 1 — Cover & Hook (0:00–0:30 · 30 s)
- **Say (EN):** *"Safe holds over 100 billion dollars on Ethereum, and Sablier handles streaming payroll for hundreds of Web3 teams. On Cardano, funded organizations still manage treasuries in single-key wallets or trade raw CBOR files over Discord. We built Citax Vault — programmable multisig treasury, atomic streaming payroll, milestone escrow, and policy-bounded AI corporate cards, natively on eUTxO."*
- **Nota (ES):** Arrancar con seguridad y calma. Dejar en claro en la primera frase que es **tesorería corporativa B2B completa**, no un juguete de agentes.

### Slide 2 — The Problem & Catalyst Demand (0:30–1:25 · 55 s)
- **Say (EN):** *"The AlphaGrowth Cardano PRIME audit put exact numbers on this gap: 43.8 out of 100 in Multisig & Treasury, and 50.0 in Business Smart Accounts. And the demand already exists on Cardano: through Fund 14, Project Catalyst has funded over 2,200 proposals with more than 200 million ADA — 131 to 258 new teams every funding round, all legally and publicly accountable for milestones. Today those teams face three pains: single-key custody risk, all-or-nothing operational access for employees or AI agents, and manual spreadsheet reporting instead of live on-chain proof."*
- **Nota (ES):** Enfatizar que **no dependemos de crear demanda nueva**: Catalyst ya tiene cientos de tesorerías activas que necesitan esto hoy.

### Slide 3 — The Product & eUTxO Advantage (1:25–2:30 · 65 s)
- **Say (EN):** *"Citax Vault is a non-custodial corporate treasury built for how eUTxO actually works. First, an M-of-N Main Treasury with PR-style partial signing coordinated off-chain by our Rust API — zero private keys ever touch our servers. Second, an eUTxO superpower: Atomic Batch Funding — one transaction and one M-of-N signature round pays the protocol fee once and spawns up to 25 linear Vesting payroll streams or milestone escrows in parallel, cutting multisig friction by over 75% versus EVM. Third, 1-of-1 Operating Smart Accounts and AI Agent Corporate Cards bounded by on-chain withdraw-0 guardrails — spending limit, allowlist, period limit, cooldown, and fee cap. And fourth, a public Proof-of-Treasury portal at `/audit/:vaultId` with one-click Catalyst Milestone PoA exports."*
- **Nota (ES):** Acá conectás todos los módulos en una sola historia coherente: *la bóveda principal gobierna, los lotes pagan nómina/contratistas en 1 firma, las tarjetas operativas delegan gasto diario con límites on-chain, y `/audit` rinde cuentas*.

### Slide 4 — Live on Cardano Preprod (2:30–3:35 · 65 s)
- **Say (EN):** *"Everything is live today on Cardano Preprod and Cloudflare Workers — and judges can explore the entire protocol at `/try` in two minutes without pasting an API key or connecting a wallet, because our Worker proxies Demeter server-side. We executed and verified all 8 lifecycle flows on Preprod Cardanoscan: a 2-of-3 atomic batch spend creating a 30-day Vesting stream and a Milestone Escrow in a single transaction, a live Vesting claim, a guardrailed AI Agent spend, a full 5-guardrail CIP-33 spend, a hardened Escrow approval, and an explicit Escape Hatch test where we paused the protocol and proved Escrow Refund still releases user funds after the deadline."*
- **Nota (ES):** Si el jurado quiere ver pantalla en vivo, abrir `https://citax-front.nicotrib699.workers.dev/try` o el video de 90s ya grabado en R2.

### Slide 5 — Architecture, Tools & L1 Engineering (3:35–4:45 · 70 s)
- **Say (EN):** *"We scaffolded with `cardano-init` preserving the clean `blueprint/plutus.json` and `.env` seams, and composed three `ContractsLibrary v0.2.0` primitives — `Settings`, `Smart Wallet` with `withdraw-0` rules, and `Linear Vesting` — with two custom Plutus V3 Aiken validators: `protocol_fee_guard` and `milestone_escrow`. When we composed all 5 guardrails plus our fee guard inline, we hit Cardano's real 16,384-byte transaction limit at over 20 kilobytes. Instead of hiding it, we shipped both an L1-safe inline profile and full CIP-33 Reference Scripts live on Preprod — dropping a 5-guardrail spend from 22.7 kilobytes down to 1,656 bytes, a 91.7% reduction."*
- **Nota (ES):** A los jueces de Always True / IOG / TXpipe les importa muchísimo ver ingeniería real de L1 (16 KB -> CIP-33 medido en Preprod).

### Slide 6 — Security & Verification Rigor (4:45–5:40 · 55 s)
- **Say (EN):** *"Security is backed by 177 automated tests across all four stacks: 98 Aiken tests covering 1,088 checks with zero warnings, 63 dedicated adversarial `fail_*` attack tests runnable via `just attack`, automated Aiken mutation testing via `just mutate` with 27 out of 27 non-equivalent mutants killed (100%) after closing 3 real test gaps, CI enforcing zero drift against Preprod via `check-preprod`, 46 off-chain Vitest tests including positive and negative Yaci DevKit end-to-end suites, 10 Rust API tests, and 23 frontend tests. We also caught and patched two real eUTxO vulnerabilities pre-deploy — `payee == fee_collector` self-double-satisfaction and exact locked-value enforcement in `milestone_escrow.Approve` — while keeping `Refund` pause-immune so funds can never be held hostage."*
- **Nota (ES):** Nombrar explícitamente los 2 bugs reales que encontramos y arreglamos durante el desarrollo (`payee == fee_collector` self-double-satisfaction y exact locked value en `Approve`). Eso transmite honestidad técnica real.

### Slide 7 — Business Model, Pricing & Unit Economics (5:40–6:45 · 65 s)
- **Say (EN):** *"Citax Vault needs zero liquidity bootstrapping and zero custody license — it monetizes from the very first team through two streams: an on-chain 0.50% protocol fee already enforced in our validators, plus a 79-dollar-per-month Pro SaaS tier, yielding 139 to 208 dollars in blended monthly ARPU per active team. Compared to Safe Pro at 189 to 669 euros a month and Sablier's 99-dollar flat fee per withdrawal, we are 2.5x cheaper on entry SaaS and charge zero interface fee on Vesting claims. Better yet, our go-to-market for the first 10 to 25 customers in 90 days uses two concrete wedges: first, free Starter + one-click CIP-8 Milestone PoA for the 130 to 200 newly funded Project Catalyst Fund 15 teams at disbursement; second, converting treasuries over 32,000 dollars to Pro at zero net cost because Cardano's native 3% liquid SPO staking automatically pays the 79-dollar subscription. Breakeven is just 2 Pro teams; at 25 teams we reach 32k ARR, and at 150 teams we cross 310k ARR with 94%+ gross margins."*
- **Nota (ES):** Cerrar esta slide con dos frases memorables: **breakeven con 2 equipos Pro** y **costo neto \$0 de Pro vía staking nativo de Cardano**. Dejar claro el foso: *quien controla la bóveda M-de-N principal controla toda la nómina, escrows y tarjetas IA downstream*.

### Slide 8 — Roadmap, Team & Close (6:45–7:30 · 45 s)
- **Say (EN):** *"Our roadmap to Mainnet is pragmatic: Q1 2027 is an independent external audit of our two small Aiken validators plus `ContractsLibrary` modules, native stablecoin (`USDM`/`DJED`) fee support, and in-app SPO delegation; Q2 2027 is Mainnet launch onboarding our first 10 Catalyst teams and migrating `ProtocolSettings` to a timelocked `ContractsLibrary DAO`. We are three engineers from Argentina — Matías on Rust and PWA, Valentín on spec and Aiken validators, and Nicolás on MeshJS, Yaci DevKit, and Cloudflare infrastructure. Citax Vault is live, tested, and ready to become Cardano's default corporate treasury. Thank you — happy to take your questions."*

---

## 3. Tough Judge Q&A — 8 Prepared Answers

1. **Q: Why should a team use Citax Vault instead of a standalone AI-agent wallet (like x402-focused agent wallets)?**  
   **A:** Companies don't want an isolated silo for AI agents — they want **one corporate treasury** where founders control the M-of-N Main Vault, pay employees via atomic `Vesting` batches, pay contractors via `milestone_escrow`, and issue policy-bounded **AI Corporate Cards** out of the same treasury with unified audit trails (`/audit/:id`). We also already expose an MCP server (`off-chain/src/mcp.ts`), and adding an x402 facilitator hook on top of our CIP-33 AI Agent Card is a clean Q1 integration.

2. **Q: CIP-33 reference scripts lock ~85 tADA in min-UTxO per 5-rule vault. Isn't that expensive?**  
   **A:** Two key points: first, standard 1-to-2-rule vaults (`Main Treasury` and `AI Agent Card` inline profile) lock **0 tADA** in reference scripts and fit under `14 KB` inline. Second, for a corporate treasury holding 50k–500k ADA that wants all 5+ guardrails simultaneously, ~85 ADA (~$30–$60) is a one-time infrastructure deposit — and in Q1 we can deploy shared parameterized base scripts at protocol level so per-vault CIP-33 cost drops even further.

3. **Q: Doesn't `api-rust` introduce a centralized point of failure or custody risk?**  
   **A:** Zero custody risk: `api-rust` holds **no private keys**, never signs transactions, and cannot bypass any on-chain validator. It only coordinates unsigned/partially-signed CBOR proposals and serves `/audit` metadata for UX. Every co-signer inspects exact outputs in their CIP-30 wallet before signing, and if `api-rust` ever goes offline, all funds remain 100% recoverable directly on Cardano L1 via the CLI or any MeshJS client.

4. **Q: How do you prevent double satisfaction across multiple vaults or escrows in one transaction?**  
   **A:** Every vault fee output must carry `InlineDatum(FeeTag { wallet, wallet_token_name })`, and every escrow payout/fee must carry `InlineDatum(EscrowPayoutTag { escrow_ref })` bound to the exact spent `OutputReference`. We also hardened the `payee == fee_collector` edge case (requiring `total_tagged >= amount_lovelace`) and reject `DatumHash` and split outputs. All of this is verified by 61 adversarial `fail_*` tests and our mutation testing suite (`just mutate`).

5. **Q: What if your team's admin key for `ProtocolSettings` gets compromised?**  
   **A:** Two immutable on-chain circuit breakers: (a) `fee_bps` has a compile-time hard ceiling of `<= 500` (5%) enforced on every read in `protocol_settings.ak`, and (b) `milestone_escrow.Refund` intentionally bypasses `pause_protocol` once `deadline` passes (and `Linear Vesting.Claim` is unaffected by our pause), so user funds can never be frozen indefinitely. For Mainnet, `ProtocolSettings` moves to a timelocked `ContractsLibrary DAO` multisig.

6. **Q: How do you handle eUTxO contention when a company grows?**  
   **A:** By separating governance from operations: the M-of-N Main Treasury executes low-frequency batch spends (creating up to 25 independent `Vesting` or `milestone_escrow` UTxOs in 1 tx so employees claim in parallel with zero contention), while daily operational spend runs in isolated 1-of-1 Operating Smart Accounts / AI Agent Cards with their own independent UTxOs.

7. **Q: `ContractsLibrary v0.2.0` is pre-release and unaudited — how do you get to Mainnet safely?**  
   **A:** We are 100% explicit in `README.md` and `SECURITY.md` that this is Preprod-only until audited. Our custom surface area is intentionally tiny — just two Plutus V3 validators (`2,488 B` and `3,453 B`) — keeping an external Aiken audit affordable (~$15k–$25k), funded via Catalyst / CF Mainnet grant and paid back in 6–9 months under our conservative 25-team scenario.

8. **Q: How do you acquire your first 25 paying teams?**  
   **A:** Direct distribution into **Project Catalyst** (131–258 newly funded teams per round with mandatory milestone accountability, where `/audit/:vaultId` + CIP-8 Milestone PoA exports solve an immediate compliance headache), followed by Cardano DAOs, SPO treasuries, and Web3 dev shops paying distributed contractors.

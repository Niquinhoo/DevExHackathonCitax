# Architecture & Technical Decisions (ADRs)

Concise engineering record of the key protocol, Cardano L1, and product decisions behind **Citax Vault**.  
Companion docs: [`spec/citax-vault.md`](../spec/citax-vault.md) · [`SECURITY.md`](../SECURITY.md) · [`spec/threat-model.md`](../spec/threat-model.md) · [`FEEDBACK.md`](../FEEDBACK.md)

---

## Summary Table

| ID | Decision | Alternative Rejected | Key Reason |
|---|---|---|---|
| **D-01** | Compose `ContractsLibrary v0.2.0` (`Settings`, `Smart Wallet`, `Vesting`) + 2 small custom Plutus V3 validators | Monolithic all-in-one treasury validator | Smaller audit surface, idiomatic `withdraw-0` composition, zero reinvention of vesting/settings |
| **D-02** | Use untyped `settingsScript` for `ProtocolSettings` & `WalletConfig` | `settingsTypedScript` | `settingsTypedScript` expects a 1-field `Constr(0, [_])`; our datums carry 2–4 fields |
| **D-03** | Tag outputs with `InlineDatum(FeeTag)` & `InlineDatum(EscrowPayoutTag)` + explicit `payee == fee_collector` branch | Untagged address-sum checks | Prevents cross-vault, multi-escrow, cross-validator (`V3`), and self-double-satisfaction (`V4`) |
| **D-04** | Make `milestone_escrow.Refund` bypass `pause_protocol` after `deadline` | Pause blocks all escrow paths | Guarantees user funds can never be trapped by a compromised or offline protocol admin |
| **D-05** | Ship **CIP-33 Reference Scripts** (`1,456 B` mint / `1,656 B` spend) + L1-safe inline fallback (`<= 2` extra rules) | Dropping guardrails or staying >16 KB | Inline 5-guardrail registration hits `20,013 B` (`TX_TOO_LARGE > 16,384 B`); CIP-33 cuts tx size by **91.7%** |
| **D-06** | Non-custodial Rust Axum coordinator + Cloudflare Worker Demeter proxy | Server-held keys / browser-side Blockfrost key | Zero key custody; Demeter API key stays in a Cloudflare Worker secret, never in the JS bundle |
| **D-07** | Intersect `wallet.getUtxos()` with live chain UTxOs (`liveUtxos.ts`) | Blindly trusting CIP-30 wallet cache | Prevents `BadInputsUTxO` when chaining consecutive Preprod transactions in Lace/Eternl |
| **D-08** | Read-only `/try` walkthrough with wallet-less submits disabled | Server-side faucet mnemonic signing txs | Zero server-side key risk and zero synthetic `bbbb...` hashes; real 3-wallet signing is proven in the 90s Preprod video |

---

## Decision Details

### D-01 — Composing `ContractsLibrary v0.2.0` vs. a Monolithic Validator
- **Choice:** Reuse precompiled `Settings`, `Smart Wallet` (+ built-in `withdraw-0` rules), and `Linear Vesting` from `ContractsLibrary v0.2.0`, adding only `protocol_fee_guard.ak` (`withdraw` + CIP-69 `publish`) and `milestone_escrow.ak` (`spend`).
- **Trade-off:** Pins us to `contracts-library-aiken` / `@contracts-library/meshjs` `v0.2.0` (pre-release), mitigated by pinning both packages together and isolating all custom business logic in two small, 95-test-covered Plutus V3 scripts.

### D-02 — Untyped `settingsScript` for Multi-Field Settings
- **Choice:** Deploy both global `ProtocolSettings` (`fee_bps`, `min_fee_lovelace`, `fee_collector`, `pause_protocol`) and per-vault `WalletConfig` (`members`, `threshold`) via untyped `settingsScript`.
- **Context:** `settingsTypedScript` validates a single-field datum shape and rejects multi-field records. Documented in [`FEEDBACK.md`](../FEEDBACK.md) (#2).

### D-03 — Tagged Outputs for Anti-Double-Satisfaction (`V1–V4`)
- **Choice:** Every vault fee output must carry `InlineDatum(FeeTag { wallet, wallet_token_name })`, and every escrow payout/fee must carry `InlineDatum(EscrowPayoutTag { escrow_ref })` bound to the exact spent `OutputReference`. When `payee == fee_collector`, `milestone_escrow` validates the combined `net + fee` amount.
- **Verification:** Covered by `R5`, `R14`, `R15`, and cross-validator `V3` tests in `protocol_fee_guard.ak` and `milestone_escrow.ak`.

### D-04 — Pause-Immune `Refund` Escape Hatch & Hard 5% Fee Cap
- **Choice:** `fee_bps` is hard-capped at `<= 500` (5%) in both validators, and `milestone_escrow.Refund` ignores `pause_protocol == True` once `finite_lower_bound >= deadline`.
- **Verification:** Proven live on Cardano Preprod (`Pause 5e5fd3fa` → `Refund 34175008` → `Unpause 649d07b5`).

### D-05 — Solving Cardano's 16 KB Transaction Size Limit with CIP-33
- **Context:** Registering `Smart Wallet` + `protocol_fee_guard` + all 5 built-in guardrails inline totaled `20,013 bytes` (`TX_TOO_LARGE > 16,384 B`).
- **Choice:** Implemented two layers:
  1. **L1-safe inline profile:** `MAX_INLINE_EXTRA_RULES = 2` (`13,856 B`, verified live on Preprod `ai-agent-card`).
  2. **CIP-33 Reference Scripts (`vault.ts` + `reference-scripts.ts`):** publishes scripts in `<12.5 KB` batches and invokes them by reference, reducing a full **5-guardrail + fee-guard** vault to **`1,456 B` mint (`fd32cd8f`) / `1,656 B` spend (`aa821ff7`)** live on Preprod.

### D-06 — Non-Custodial Rust Coordinator & Server-Side Demeter Proxy
- **Choice:** `api-rust` (Axum 0.8 on Cloudflare Containers) stores only public vault metadata, partial-signed CBORs, and `/audit` records — zero keys or mnemonics. The frontend Worker (`front-react-vite/worker`) proxies `/chain/*` to Demeter using a Cloudflare Worker secret so no provider key ever ships to the browser and Koios browser CORS issues are eliminated.

### D-07 — Stale-UTxO Filtering for Browser CIP-30 Wallets (`liveUtxos.ts`)
- **Choice:** Intersect `wallet.getUtxos()` with live chain UTxOs (4s timeout with safe fallback) before building transactions, preventing `BadInputsUTxO` errors when chaining consecutive Preprod transactions in Lace/Eternl.

### D-08 — Honest Read-Only `/try` Flow Without Server-Side Custodial Keys
- **Choice:** Provide a bilingual (`EN / ES`) 5-step interactive tour at `/try` where simulations, Pre-Flight checks, Prompt-Injection demos, and Catalyst PoA exports work with zero setup, while real on-chain submits remain disabled until a CIP-30 Preprod wallet is connected (eliminating synthetic `bbbb...` hashes and server-side faucet key risk).

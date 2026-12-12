# Security Policy & eUTxO Threat Model — Citax Vault

This document summarizes Citax Vault's on-chain security model, the concrete vulnerabilities discovered and fixed during development, the automated test matrix mapping attacks to assertions, and explicit **known limitations / non-guarantees**.

> **Status:** Hackathon / Cardano Preprod deployment. Custom validators (`protocol_fee_guard.ak`, `milestone_escrow.ak`) are backed by **98 Aiken tests (1,088 checks)**, **27/27 non-equivalent mutants killed (`just mutate`)**, **46 off-chain Vitest tests** (including 2 Yaci DevKit E2E suites), **10 Rust API tests** and **23 frontend + Worker tests** (177 automated tests total), but have **not** undergone a formal third-party audit. `ContractsLibrary v0.2.0` is an unaudited pre-release preview from IOG. **Do not deploy to Cardano Mainnet without an independent audit.**

---

## 1. Scope & Validator Inventory

| Component | Source / Origin | Role |
|---|---|---|
| `protocol_fee_guard` | [`on-chain/validators/protocol_fee_guard.ak`](on-chain/validators/protocol_fee_guard.ak) | `withdraw-0` Smart Wallet spending rule + CIP-69 `publish` guard enforcing protocol pause & tagged fee payout |
| `milestone_escrow` | [`on-chain/validators/milestone_escrow.ak`](on-chain/validators/milestone_escrow.ak) | Milestone-locked deliverable escrow (`Approve` by payer/arbiter with tagged payout & fee; pause-immune `Refund` by payer after `deadline`) |
| `protocol_settings` | [`on-chain/lib/protocol_settings.ak`](on-chain/lib/protocol_settings.ak) | Shared `ProtocolSettings` reader (`0 <= fee_bps <= 500`, `min_fee_lovelace >= 0`), `compute_fee`, and strict `is_after_or_at` validity-range helper |
| `Settings`, `Smart Wallet`, `Linear Vesting` | `input-output-hk/contracts-library-aiken` + `@contracts-library/meshjs` (`v0.2.0`, pinned) | Base Smart Account, `withdraw-0` guardrails (`spendingLimit`, `allowList`, `cooldown`, etc.), and streaming payroll |

All protocol invariants are specified in [`spec/citax-vault.md`](spec/citax-vault.md).

---

## 2. eUTxO Threat Model & Mitigations

| Attack Vector | Threat | On-Chain Enforcement |
|---|---|---|
| **Multi-UTxO Double Satisfaction** | Two vaults or two escrows spent in the same transaction try to share a single fee or payout output. | Every fee output must carry an inline `FeeTag(wallet_token_name)` datum; every escrow payout/fee must carry an inline `EscrowPayoutTag(spent_output_ref)`. Datum hashes (`DatumHash`) and split outputs are rejected. |
| **Self-Double-Satisfaction (`payee == fee_collector`)** | In `milestone_escrow.Approve`, if the contractor address equals `fee_collector`, one tagged output could satisfy both the payout check and the fee check. | When `payee == fee_collector`, `milestone_escrow` requires a single tagged output with value `>= net_payout + fee` (`>= amount`), eliminating overlap (`028610d`). |
| **Forged `ProtocolSettings` UTxO** | Attacker passes a fake Settings reference input with `fee_bps = 0` or `pause_protocol = False`. | `settings_policy` and `settings_token_name` are compile-time validator parameters; `read_protocol_settings` matches exact PolicyId + AssetName in `tx.reference_inputs` (never spent inputs), and refuses forged inputs even when listed before the real one. |
| **Admin Fee Extraction / Griefing** | Compromised protocol admin sets `fee_bps = 10000` (100%) or negative values to brick or drain users. | Hard compile-time ceiling `0 <= fee_bps <= 500` (5% max) and `min_fee_lovelace >= 0` enforced on every read in `protocol_settings.ak`. |
| **Admin Pause Lock-In (Funds Held Hostage)** | Protocol admin sets `pause_protocol = True` indefinitely to freeze escrowed funds. | `milestone_escrow.Refund` intentionally **does not** check `pause_protocol`; after `deadline`, the payer can always recover locked funds (verified live on Preprod: Pause `5e5fd3fa…` → Refund `34175008…` → Unpause `649d07b5…`). |
| **Validity-Range Upper-Bound Manipulation** | Attacker sets `valid_until >= deadline` with an unbounded or pre-deadline `valid_from` to refund an escrow early. | `is_after_or_at` inspects only `tx.validity_range.lower_bound` (strictly handling both inclusive and exclusive finite bounds; `NegativeInfinity` always fails). |
| **CIP-69 Rule Unregistration Bypass** | Vault operator tries to unregister `protocol_fee_guard`'s staking credential inside a `Spend` transaction to dodge fees. | `protocol_fee_guard.publish` only permits `RegisterCredential` on vault `Mint` and `UnregisterCredential` when the vault NFT is burned (`Close`); `UnregisterCredential` during `Spend` and `DelegateCredential` are unconditionally rejected. |
| **Overfunded / Underfunded Escrow Drain** | Approving an escrow whose locked UTxO has extra tokens or surplus ADA lets the approver siphon surplus value; or approving underfunded UTxO causes accounting mismatch. | `milestone_escrow.Approve` requires the spent UTxO to hold **exact** `datum.amount` lovelace and no unexpected native assets (`11b3fcf`); `Refund` permits recovering overfunded, underfunded, or zero-amount UTxOs so funds can never be permanently trapped. |
| **Stake-Credential Hijack on Payout/Fee** | Attacker preserves the recipient's payment key hash while swapping the stake credential to steal staking rewards. | Full `Address` equality (`payment_credential` + `stake_credential`) is verified for both `payee` and `fee_collector`. |
| **Off-Chain Address Poisoning** | Attacker sends dust from a vanity lookalike address sharing prefix/suffix with a vault or allowlisted vendor so operators copy-paste the wrong address. | `PreFlightSimulator` runs `detectAddressPoisoning` against vault, allowlist, and connected addresses, flagging prefix+suffix lookalikes before proposal creation or signing. |

---

## 3. Real Vulnerabilities & L1 Issues Found and Fixed During Development

1. **`milestone_escrow` Self-Double-Satisfaction (`028610d`):** Discovered during adversarial review that if `payee == fee_collector`, separate `any` checks over `tx.outputs` could match the same `EscrowPayoutTag` output for both `net_payout` and `fee`. Fixed by enforcing `value >= amount` (`net_payout + fee`) in the `payee == fee_collector` branch and adding `fail_approve_self_double_satisfaction_payee_equals_collector` + `fail_approve_payee_equals_collector_two_escrows_share_outputs`.
2. **`milestone_escrow` Locked Value & Native-Asset Mismatch (`11b3fcf`):** Discovered that an overfunded escrow or one holding stray native tokens allowed an approver to sweep the surplus, while overly strict `Refund` checks could trap malformed UTxOs. Fixed `Approve` to enforce exact locked value (`lovelace == amount`, ADA-only) while keeping `Refund` always recoverable after `deadline`, then redeployed and re-verified on Preprod (`bde0f44`).
3. **Cardano L1 16 KB Tx Size Overflow (`3a5ddb7`):** Composing `smart_wallet` (`5,922 B`) + `protocol_fee_guard` (`3,550 B`) + all 5 `ContractsLibrary` guardrails inline reached `20,013 B` (`21,477 B` full tx > `16,384 B` Cardano L1 ceiling). Enforced `MAX_INLINE_EXTRA_RULES = 2` (`<= 14.5 KB` inline; `13,856 B` live on Preprod) across SDK & UI presets with a real-time byte estimator.
4. **Min-UTxO Failure on Smart Wallet Mint (`31db229`):** `@contracts-library/meshjs@0.2.0` `walletMintParts` hardcoded `1.5 ADA` min-UTxO (`OUTPUT_BELOW_MIN_COIN`, Conway requires `2,047,250` lovelace with 6 inline spenders). Patched to `MIN_VAULT_LOVELACE = 3_000_000n` in `off-chain/src/vault.ts`.
5. **Yaci DevKit `data_hash` Inconsistency (`9e5b32c`):** Yaci returned inconsistent `data_hash` metadata alongside inline datums on script UTxOs, breaking off-chain datum lookup. Hardened `off-chain/` UTxO matching to inspect `plutusData` directly.

---

## 4. Test-to-Invariant Coverage Matrix

All **98 Aiken tests (1,088 checks)** run via `just test-on-chain` (`aiken check`); **63 adversarial `fail_*` tests** run standalone via `just attack`; **44 off-chain Vitest** via `just test-off-chain`, plus the **2 Yaci DevKit E2E suites** via `just test-integration` (both run by `just test`); **10 Cargo tests** via `cargo test --locked`; **23 frontend tests** via `just test-frontend`.

| Security Invariant | Key Automated Tests (`on-chain/`) |
|---|---|
| Anti-double-satisfaction (`FeeTag` / `EscrowPayoutTag`, inline only, no split) | `fail_spend_double_satisfaction_wrong_tag`, `fail_two_wallets_share_one_fee_output_double_satisfaction`, `fail_spend_fee_tag_as_datum_hash_not_inline`, `fail_spend_fee_split_across_two_tagged_outputs`, `fail_approve_two_escrows_one_payout_double_satisfaction`, `fail_approve_two_escrows_untagged_big_output_double_satisfaction`, `fail_approve_payout_tag_as_datum_hash_not_inline`, `fail_approve_payout_split_across_two_tagged_outputs` |
| Self-double-satisfaction (`payee == fee_collector`) | `fail_approve_self_double_satisfaction_payee_equals_collector`, `pass_approve_payee_equals_collector_full_amount`, `fail_approve_payee_equals_collector_two_escrows_share_outputs` |
| Authenticated Settings NFT & fee cap (`<= 500 bps`) | `fail_spend_fake_settings_nft`, `fail_spend_forged_settings_zero_fee_wrong_policy`, `fail_spend_forged_settings_right_policy_wrong_token_name`, `fail_spend_forged_settings_listed_first_cannot_override_real`, `fail_spend_settings_as_spent_input_not_reference`, `fail_spend_excessive_fee_bps_cap`, `fail_approve_forged_unpaused_settings_cannot_override_real_pause`, `fail_approve_excessive_fee_bps_cap` |
| CIP-69 `publish` & continuation integrity | `pass_publish_register_on_mint`, `pass_publish_unregister_on_close`, `fail_publish_unregister_during_spend`, `fail_publish_delegate_rejected`, `fail_spend_guard_removed_from_continuation_spenders`, `fail_spend_guard_state_tampered_in_continuation` |
| Pause & pause-immune `Refund` escape hatch | `fail_spend_when_paused`, `fail_approve_when_paused`, `pass_refund_after_deadline_even_when_paused`, `fail_refund_before_deadline_using_upper_bound`, `fail_refund_unbounded_before`, `fail_refund_inclusive_lower_bound_one_ms_before_deadline`, `pass_refund_exclusive_lower_bound_one_ms_before_deadline` |
| Exact locked value & full address (stake cred) | `fail_approve_insufficient_locked_utxo`, `fail_approve_overfunded_escrow_surplus_to_approver`, `fail_approve_escrow_holding_extra_token`, `pass_refund_overfunded_escrow`, `pass_refund_underfunded_escrow`, `fail_spend_fee_to_collector_key_with_attacker_stake_credential`, `fail_approve_payout_to_payee_key_with_attacker_stake_credential` |
| Property / fuzz invariants (10 fuzzers, 1,000+ cases) | `fuzz_compute_fee_respects_floor_and_bps`, `fuzz_compute_fee_monotonic_in_amount`, `fuzz_compute_fee_zero_or_negative_amount`, `fuzz_is_after_or_at_strictly_checks_lower_bound`, `prop_guard_accepts_exact_fee_for_any_outflow_and_bps`, `prop_guard_rejects_any_fee_shortfall`, `prop_escrow_accepts_exact_payout_and_fee`, `prop_escrow_rejects_any_payout_shortfall`, `prop_escrow_refund_rejects_any_lower_bound_before_deadline`, `prop_escrow_refund_accepts_any_lower_bound_at_or_after_deadline` |

---

## 5. Known Limitations & Non-Guarantees

We document these explicitly so auditors and operators understand the exact trust boundary:

1. **Direct Payment to `fee_collector` from a Vault (`protocol_fee_guard`):** If a vault intentionally pays the protocol's `fee_collector` address directly AND tags that output with `FeeTag(wallet_token_name)`, that payment also satisfies the fee requirement (explicitly documented and tested in `known_limitation_payment_to_fee_collector_doubles_as_fee` in `protocol_fee_guard.ak`). Treasury spenders do not normally pay `fee_collector` directly, and `milestone_escrow` is immune because it enforces `value >= amount`.
2. **Protocol Admin Trust (`ProtocolSettings`):** The `ProtocolSettings` authority can toggle `pause_protocol` (pausing new vault spends and escrow approvals, though never `milestone_escrow.Refund` after `deadline` or `Linear Vesting.Claim`) and update `fee_bps` up to the immutable `500 bps` (5%) ceiling. In production, `ProtocolSettings` should itself be controlled by a timelocked governance multisig.
3. **Vault Admin Key Compromise:** A vault's own `UpdatePermissions` signer set can change vault members, thresholds, and non-protocol rules. Compromise of a threshold of vault admin keys compromises that vault (not other vaults or global settings).
4. **Unaudited Upstream Library (`ContractsLibrary v0.2.0`):** `Settings`, `Smart Wallet`, and `Linear Vesting` come from IOG's pre-release `contracts-library` preview.
5. **Single-UTxO Vault Contention & Inline Script Size:** Concurrent spends from the same vault UTxO contend in the same block (standard eUTxO behavior; operators batch up to 25 recipients in 1 tx). Inline vaults are capped at `MAX_INLINE_EXTRA_RULES = 2` (`<= 14.5 KB`) until CIP-33 reference scripts ship in v1.1.
6. **Off-Chain Coordinator (`api-rust`) Is Untrusted:** `api-rust` stores unsigned/partially-signed CBOR proposals and metadata for UX convenience only; it holds **zero private keys** and cannot forge signatures or bypass on-chain validators. Every co-signer verifies outputs in their CIP-30 wallet before signing.

---

## 6. Automated Mutation Testing (`just mutate`)

To verify that every on-chain security invariant is actively enforced by tests (not merely covered by happy-path assertions), [`on-chain/scripts/mutate.py`](on-chain/scripts/mutate.py) runs **28 targeted mutations** across `protocol_settings.ak`, `protocol_fee_guard.ak`, and `milestone_escrow.ak` inside an isolated temporary sandbox (workspace `.ak` files and `blueprint/plutus.json` are never touched).

- **Result:** **27/27 non-equivalent mutants killed (100.0%)** + **1 equivalent defense-in-depth mutant** (`M14`: `expect datum.amount_lovelace > 0` in `milestone_escrow.ak`, already guaranteed by `expected_payout = amount - fee; expect expected_payout > 0`).
- **Real test gaps caught & closed:** Running mutation testing initially uncovered 3 surviving mutants (`M01` negative `fee_bps` when `min_fee` was paid, `M05` `min_fee_lovelace` floor in `compute_fee`, and `M18` `expected_payout == 0` when `amount == min_fee`). Three dedicated tests were added without altering validator logic (`node off-chain/scripts/check-preprod.mjs`: **7/7 OK, 0 drift**).
- **Reproduce:** `just mutate` (runs in ~90s across 4 parallel sandboxes).

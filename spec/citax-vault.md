# Citax Vault Protocol Specification

> Protocol specification for **Citax Vault** (team **Citax**, Cardano DevX Hackathon 2026):
> Programmable Multisig Treasury, Business Smart Accounts, Streaming Payroll, and Milestone Escrow on Cardano.
>
> Built with `cardano-init` and composed with IOG's `ContractsLibrary` (`v0.2.0`).
> Security audit & red-team threat model: [`spec/threat-model.md`](./threat-model.md).

---

## 1. Overview

**Citax Vault** addresses two critical gaps identified in the AlphaGrowth Cardano DeFi Audit:
- **Multisig & Treasury (43.8 / 100):** Teams (Catalyst recipients, DAOs, Web3 startups) need an M-of-N shared treasury with verifiable spending policies, linear payroll streaming, and milestone-based contractor payouts.
- **Business Smart Accounts / Wallets (50.0 / 100):** Organizations need delegated operating accounts ("corporate cards") where an operator can spend with 1 signature under strict on-chain guardrails (per-tx limit, rolling period limit, cooldown window, recipient allowlist, fee cap) controlled by the company's admin.

The protocol **composes** three precompiled, standardized building blocks from `ContractsLibrary` (`v0.2.0`) with **two new custom Aiken validators** built for this hackathon:

| Component | Source | Role |
|---|---|---|
| **Settings** (`settingsScript`) | `ContractsLibrary` (Use) | Two distinct deployments: (1) **ProtocolSettings** (global pause switch + fee parameters), (2) per-vault **WalletConfig** (`members`, `threshold`). |
| **Smart Wallet** (`smart_wallet` + built-in `withdraw-0` rules) | `ContractsLibrary` (Use & Compose) | Base M-of-N vault + pluggable spending rules (`lovelace_spending_limit`, `lovelace_spending_period_limit`, `spending_window`, `full_recipient_allow_list`, `fee_cap`). |
| **Linear Vesting** (`vesting`) | `ContractsLibrary` (Use & Compose) | Continuous linear payroll streams funded directly from a Smart Wallet or user wallet; claimable by beneficiary, recoverable after `recoveryTime`. |
| **`protocol_fee_guard`** (`withdraw` + `publish`) | **New — Custom Aiken** | Custom `Smart Wallet` `withdraw-0` spender rule that reads `ProtocolSettings` as a reference input, enforces `!pause_protocol`, and guarantees protocol fee payment on net outflows with anti-double-satisfaction tagging. |
| **`milestone_escrow`** (`spend`) | **New — Custom Aiken** | Milestone-based contractor escrow validator with approval/refund lifecycle, deadline validation, `ProtocolSettings` pause/fee enforcement, and anti-double-satisfaction output tagging. |

---

## 2. Actors

| Actor | Role |
|---|---|
| **Protocol Admin** | Owns the global `ProtocolSettings` instance; can propose and apply updates to `pause_protocol`, `fee_bps`, `min_fee_lovelace`, and `fee_collector` (subject to `applyDelay` timelock). |
| **Vault Admin / Founders** | Creates a Main Treasury (`threshold = M` of `N`) and optional Operating Smart Accounts (`threshold = 1` with strict spending rules). Owns the vault's `WalletConfig` Settings and can call `UpdatePermissions` / `Close`. |
| **Treasury Signer (Member)** | Holds one of the `members` verification keys in `WalletConfig`. Co-signs spend proposals (sequential partial signing coordinated off-chain by `api-rust`). |
| **Operator (Smart Account User)** | Sole member (`threshold = 1`) of a delegated Operating Smart Account; can spend autonomously within on-chain `withdraw-0` limits configured by the Vault Admin. |
| **Employee / Beneficiary** | Receives a `Vesting` payroll stream; can claim vested funds at any time after `startTime`. |
| **Contractor (Payee)** | Named payee of a `milestone_escrow` UTxO; receives escrowed funds (minus protocol fee) upon approval. |
| **Arbiter** | Designated reviewer in a `milestone_escrow` UTxO who (along with `payer`) can approve milestone payout. |

---

## 3. Assets & Identifiers

1. **Protocol Settings NFT** (`protocol_settings_policy`, `SETTINGS_TOKEN_NAME = "73657474696e6773"`):
   - One-shot NFT minted by `ContractsLibrary` `settingsScript` (`launchParts`).
   - Authenticates the single global `ProtocolSettings` UTxO.
   - Its `policyId` and `tokenName` are compiled into `protocol_fee_guard` and `milestone_escrow` parameters (never trusted from a datum or redeemer).
2. **Wallet Config Settings NFT** (`wallet_settings_policy`, `SETTINGS_TOKEN_NAME`):
   - One-shot NFT per vault, minted by `settingsScript` (untyped variant, required because `WalletConfig` has 2 fields: `members` and `threshold` — verified against `@contracts-library/meshjs@0.2.0`).
   - Authenticates that vault's `WalletConfig { members, threshold }`.
3. **Smart Wallet NFT** (`wallet_policy`, `wallet_token_name`):
   - One-shot NFT per vault, minted by `smart_wallet` (`walletMintParts`).
   - Authenticates the vault's single state UTxO carrying its `WalletDatum { spenders, depositors }` and locked ADA/native assets.

---

## 4. Data Types & Validators

### 4.1 Global `ProtocolSettings` (stored in `SettingsDatum.current`)

Stored in a `ContractsLibrary` `settingsScript` UTxO:

```aiken
pub type ProtocolSettings {
  pause_protocol: Bool,
  fee_bps: Int,               // Basis points: 0..500 (0% to 5%, e.g. 50 = 0.50%)
  min_fee_lovelace: Int,      // Minimum fee when fee_bps > 0 (default 1_500_000 = 1.5 ADA to safely cover min-UTxO with inline FeeTag datum)
  fee_collector: Address,     // Destination address for protocol revenue
}
```

- **Bounds invariant (checked on-chain when reading):** `fee_bps >= 0 && fee_bps <= 500`, `min_fee_lovelace >= 0`.
- **Pause invariant:** While `pause_protocol == True`, both `protocol_fee_guard` spends and `milestone_escrow` approvals fail. Note: `milestone_escrow` refunds after `deadline` remain allowed even when paused so user funds can never be trapped permanently!

---

### 4.2 Custom Validator 1: `protocol_fee_guard` (`on-chain/validators/protocol_fee_guard.ak`)

A custom **CIP-69 `withdraw-0` spender rule** for `ContractsLibrary` `Smart Wallet`.

#### Parameters
- `wallet: Credential` — Payment credential (`Script(wallet_policy)`) of the pinned `Smart Wallet` (matches `ContractsLibrary` `WalletScriptParams`).
- `wallet_token_name: AssetName` — Asset name of the pinned `Smart Wallet`'s identifying NFT.
- `settings_policy: PolicyId` — Policy ID of the global `ProtocolSettings` NFT.
- `settings_token_name: AssetName` — Asset name of the global `ProtocolSettings` NFT (`"73657474696e6773"`).

#### Anti-Double-Satisfaction Output Tag
```aiken
pub type FeeTag {
  wallet: Credential,
  wallet_token_name: AssetName,
}
```

#### Handler 1: `withdraw(_redeemer: Data, _account: Credential, tx: Transaction)`
Runs automatically on every `Spend` of the pinned `Smart Wallet`:
1. **Read global settings:** Locate the unique reference input holding `1` of `(settings_policy, settings_token_name)` and decode `SettingsDatum.current` as `ProtocolSettings`.
2. **Enforce live protocol:** Require `!settings.pause_protocol` and `settings.fee_bps >= 0 && settings.fee_bps <= 500`.
3. **Locate authenticated wallet input & continuation output:**
   - Find the unique input in `tx.inputs` holding `1` of `(wallet_policy, wallet_token_name)` → `in_lovelace`.
   - Find the unique output in `tx.outputs` at the same address holding `1` of `(wallet_policy, wallet_token_name)` → `out_lovelace`.
   - Compute `net_outflow = in_lovelace - out_lovelace`.
4. **Enforce fee payment:**
   - If `settings.fee_bps == 0 || net_outflow <= 0`: pass (zero-fee mode or token-only outflow).
   - Otherwise, compute:
     `raw_fee = net_outflow * settings.fee_bps / 10_000`
     `expected_fee = max(settings.min_fee_lovelace, raw_fee)`
   - Require that there exists an output in `tx.outputs` with:
     - `output.address == settings.fee_collector`
     - `lovelace_of(output.value) >= expected_fee`
     - `output.datum == InlineDatum(FeeTag { wallet_policy, wallet_token_name })`

> **Why `FeeTag`?** If a single transaction ever spends from two different Smart Wallets that both use `protocol_fee_guard`, each wallet checks for an output tagged with its own `(wallet_policy, wallet_token_name)`, completely preventing **double satisfaction**.

#### Handler 2: `publish(_redeemer: Data, cert: Certificate, tx: Transaction)`
Required by Conway / CIP-69 and `ContractsLibrary` `Smart Wallet`:
- On `RegisterCredential { credential: Script(own_hash), .. }`:
  - Allowed only if the transaction either mints `+1` of `(wallet_policy, wallet_token_name)` (`Smart Wallet` `Mint`) OR spends the authenticated wallet UTxO (`Smart Wallet` `UpdatePermissions`) AND the continuation output's `WalletDatum.spenders` contains `own_hash`.
- On `UnregisterCredential { credential: Script(own_hash), .. }`:
  - Allowed only if the transaction either burns `-1` of `(wallet_policy, wallet_token_name)` (`Smart Wallet` `Close`) OR spends the authenticated wallet UTxO (`Smart Wallet` `UpdatePermissions`) AND the continuation output's `WalletDatum.spenders` does **not** contain `own_hash` (preventing a `Spend` transaction from unregistering the guard).
- Any other certificate fails.

---

### 4.3 Custom Validator 2: `milestone_escrow` (`on-chain/validators/milestone_escrow.ak`)

A spending validator for deliverable-based contractor payouts funded from a Smart Wallet or user wallet.

#### Parameters
- `settings_policy: PolicyId` — Policy ID of the global `ProtocolSettings` NFT.
- `settings_token_name: AssetName` — Asset name of the global `ProtocolSettings` NFT.

#### Datum (`EscrowDatum`)
```aiken
pub type EscrowDatum {
  payer: Credential,                // Pluggable authorization (pubKey or Smart Wallet / DAO script via withdraw-0)
  payee: Address,                   // Contractor address receiving payout
  arbiter: Credential,              // Pluggable reviewer (pubKey or script) who can also approve payout
  amount_lovelace: Int,             // Principal locked (must be > 0)
  deadline: Int,                    // POSIX ms after which payer can refund
  milestone_hash: ByteArray,        // SHA-256 / Blake2b hash of milestone spec or ID
}
```

#### Redeemer (`EscrowRedeemer`)
```aiken
pub type EscrowRedeemer {
  Approve
  Refund
}
```

#### Anti-Double-Satisfaction Output Tag
```aiken
pub type EscrowPayoutTag {
  escrow_ref: OutputReference,      // Exact OutputReference of the spent escrow UTxO
}
```

#### Rules (`spend(datum_opt, redeemer, own_ref, tx)`)
Expect `Some(datum) = datum_opt`. The amount checks live in the `Approve` branch only, so a malformed or mis-funded escrow can always be refunded (see §6, L1/L2).

| Redeemer | Must hold |
|---|---|
| **`Approve`** | 0. Require `datum.amount_lovelace > 0` and that the escrow UTxO (`own_ref`) holds **exactly** `from_lovelace(datum.amount_lovelace)`: no surplus lovelace and no native tokens.<br>1. Read `ProtocolSettings` from the authenticated reference input.<br>2. Require `!settings.pause_protocol` and `0 <= settings.fee_bps <= 500`.<br>3. Require authorization from `datum.payer` **OR** `datum.arbiter` (via `contracts_library/authorization`: `extra_signatories` for key credential, `withdraw-0` for script credential).<br>4. Compute fee on `datum.amount_lovelace`: `fee = if settings.fee_bps == 0 { 0 } else { max(settings.min_fee_lovelace, datum.amount_lovelace * settings.fee_bps / 10_000) }`, capped so `payout = datum.amount_lovelace - fee > 0`.<br>5. Require an output to `datum.payee` with `lovelace >= payout` and `InlineDatum(EscrowPayoutTag { escrow_ref: own_ref })`.<br>6. If `fee > 0`, require an output to `settings.fee_collector` with `lovelace >= fee` and `InlineDatum(EscrowPayoutTag { escrow_ref: own_ref })`.<br>7. **If `datum.payee == settings.fee_collector`**, steps 5–6 are replaced by: the lovelace of all outputs to that address tagged `EscrowPayoutTag { escrow_ref: own_ref }` must sum to `>= datum.amount_lovelace` (one output cannot count as both payout and fee).<br>8. Approve is **not time-gated**: it stays valid after `deadline`, so after the deadline Approve and Refund race and whichever lands first wins. |
| **`Refund`** | 1. Require authorization from `datum.payer` (via `contracts_library/authorization`).<br>2. Require validity range lower bound `>= datum.deadline` (strictly checks **lower bound**, never upper bound!).<br>3. Does **NOT** fail if `pause_protocol == True` (user escape hatch: funds can never be locked forever by admin pause).<br>4. Skips the amount checks, so over-funded, under-funded or zero-amount escrows are refundable. |

---

### 4.4 Composed `ContractsLibrary` Validators (Precompiled in `@contracts-library/meshjs@0.2.0`)

1. **`Smart Wallet`** (`smartWalletScript`, `walletMintParts`, `walletDepositParts`, `walletSpendParts`, `walletUpdatePermissionsParts`, `walletCloseParts`):
   - **Main Treasury mode:** `WalletConfig { members: [founder1, founder2, founder3], threshold: 2 }`.
   - **Operating Smart Account mode:** `WalletConfig { members: [operator], threshold: 1 }`, `admin: founderKey`, guarded by built-in `withdraw-0` rules (`lovelaceSpendingLimitScript`, `lovelaceSpendingPeriodLimitScript`, `spendingWindowScript`, `fullRecipientAllowListScript`, `feeCapScript`) + our custom `protocol_fee_guard`.
2. **`Linear Vesting`** (`vestingScript`, `lockParts`, `claimParts`, `cancelParts`):
   - Used for continuous employee payroll streams.
   - `VestingDatum { beneficiary, locker, vesting, startTime, endTime, recoveryTime }` with `startTime < endTime < recoveryTime`.
3. **`Settings`** (`settingsScript`, `launchParts`, `proposeParts`, `applyParts`, `closeParts`):
   - Untyped `settingsScript` used for both `ProtocolSettings` and each vault's `WalletConfig`.

---

## 5. Core Transactions

### 5.1 Launch Global `ProtocolSettings` (One-time setup per network)
- **Inputs:** Admin seed UTxO + funding.
- **Mint:** `+1` `(protocol_settings_policy, "73657474696e6773")`.
- **Outputs:** `ProtocolSettings` UTxO with inline `SettingsDatum { current: ProtocolSettings, next: None, nextApply: None }`.

### 5.2 Create Vault (Main Treasury OR Operating Smart Account)
- **Step A (Launch WalletConfig Settings):** `launchParts` with `settingsScript` holding `WalletConfig { members, threshold }`.
- **Step B (Mint Smart Wallet):** `walletMintParts` with:
  - `registerScripts`: selected built-in rules (e.g. `lovelaceSpendingLimit`, `lovelaceSpendingPeriodLimit`, `fullRecipientAllowList`, `feeCap`) + our custom `protocol_fee_guard`.
  - `datum`: initial `WalletDatum { spenders, depositors }`.
- **Inline limit:** attached scripts must fit Cardano's 16,384-byte `maxTxSize`. Inline registration allows at most 2 extra rules + `protocol_fee_guard` (`MAX_INLINE_EXTRA_RULES`); all 5 rules + the guard + the Smart Wallet total ~20 KB.

### 5.2.1 Create Vault with CIP-33 Reference Scripts (5+ guardrails)
- **Step B0 (Publish, 2 txs for 5 rules):** after the vault's seed is fixed (`prepareVaultDeployment`), each script of the vault (Smart Wallet, every rule, `protocol_fee_guard`; all are parameterized by the wallet policy, so per vault) is put in an output's `script_ref`. Each publishing tx carries ≤ ~12.5 KB of scripts and never spends the seed. Outputs sit at the native-script address `any []` (no one can spend it), so no coin selection can consume a vault's scripts; their min-UTxO lovelace is locked for good.
- **Step B (Mint):** as §5.2, but every stake registration certificate and the mint policy name the script by reference (`VaultDeployment.refScripts: scriptHash → out ref`). The ledger reads them from reference inputs, so the tx carries no script bytes.
- **Spend (§5.4, §5.5, §5.7):** every withdraw-0 and the wallet spend use the same references. No validator changes: same scripts, same hashes, same on-chain checks.
- **Invariant:** a script hash in `refScripts` must point to a UTxO whose `script_ref` hashes to it; otherwise the ledger rejects the tx (it never runs a different script).

### 5.3 Deposit to Vault
- `walletDepositParts`: adds ADA/tokens to the vault UTxO, preserving `spenders` and NFT.

### 5.4 Direct Spend from Vault (M-of-N Multisig OR 1-of-1 Smart Account)
- **Inputs:** Vault UTxO (+ payer fee UTxO).
- **Reference inputs:** Vault's `WalletConfig` Settings UTxO + Global `ProtocolSettings` UTxO.
- **Withdrawals (withdraw-0):** All registered `spenders` including `protocol_fee_guard`.
- **Signers:** At least `threshold` keys from `WalletConfig.members` (collected sequentially via `partialSign = true` through `api-rust` when `threshold > 1`).
- **Validity range:** `[validFrom, validUntil]` (finite upper bound required when stateful rules like `spending_window` / `lovelace_spending_period_limit` are active; 30-min window for multisig coordination).
- **Outputs:**
  1. Payout to recipient (`payoutAddress`, `payoutAmount`).
  2. Protocol fee output to `settings.fee_collector` with `InlineDatum(FeeTag)` (when `fee_bps > 0`). The off-chain builders pay it from the vault itself, so it is part of the net outflow: they pick the least `fee` with `fee >= compute_fee(payout + fee)` (`vaultFeeFor` in `off-chain/src/vault.ts`).
  3. Vault continuation UTxO keeping the Wallet NFT and updated stateful `WalletDatum`.

### 5.5 Atomic Fund Payroll (`Smart Wallet` → `Linear Vesting`)
- **Single atomic transaction** composing `Smart Wallet` spend + `Vesting` `lockParts` + `protocol_fee_guard`:
  - Spends from the vault (requires M-of-N approval + satisfies all spending rules + pays `FeeTag` output).
  - Creates the `Vesting` UTxO directly at `vestingScriptAddress` with `InlineDatum(VestingDatum)`.
  - Preserves vault continuation UTxO.

### 5.5.b Atomic Batch Multi-Recipient Spend & Payroll (N Employees, 1 Signature Round)
- **eUTxO Superpower:** Before signing, the proposer configures a batch list of `N` recipients and individual amounts (`direct` payouts, `Vesting` payroll streams, and/or `milestone_escrow` locks) plus the computed **total outflow** and **single protocol fee**.
- **Single atomic transaction:**
  - Spends the vault UTxO **once** (`Smart Wallet` `Spend` — verified in `checks.ak::validate_spend_continuation`, which constrains only the vault continuation output and allows arbitrary payout outputs).
  - Evaluates M-of-N signatures **once** on the total batch amount.
  - Evaluates all `withdraw-0` spending rules and `protocol_fee_guard` **once** on the aggregate `net_outflow` (producing **one** `FeeTag` output to `settings.fee_collector`).
  - Emits all `N` payout / `Vesting` / `milestone_escrow` outputs atomically (all succeed or all revert).
  - *Constraint:* If `full_recipient_allow_list` is enabled on the vault, every target address in the batch (plus `fee_collector` and the payer's change address) must be listed in `allowed`.

### 5.6 Claim Payroll (`Linear Vesting`)
- `claimParts`: employee signs with `beneficiary` key, `validFrom = chainTime`, receives linearly vested amount, and returns the unvested remainder to `vestingScriptAddress` (until fully vested).

### 5.7 Atomic Fund Milestone Escrow (`Smart Wallet` → `milestone_escrow`)
- Spends from the vault (or directly from a user wallet) to lock `amount_lovelace` at `milestone_escrow` address with `InlineDatum(EscrowDatum)`.

### 5.8 Approve / Refund Milestone Escrow
- **Approve:** `payer` or `arbiter` signs, attaches `ProtocolSettings` reference input, pays contractor (`EscrowPayoutTag`) + protocol fee (`EscrowPayoutTag`).
- **Refund:** `payer` signs after `deadline` (`validFrom >= deadline`), recovers locked funds even if protocol is paused.

### 5.9 Agentic Smart Accounts (AI Agent / Bot Budget Cards)
- **Two-tier corporate hierarchy:** A company's **Main Treasury** (`Smart Wallet`, `threshold = M` of `N`) funds and administers an **Operating Smart Account** (`Smart Wallet`, `threshold = 1`, `members = [agentKeyHash]`, `admin = companyAdmin`) dedicated to an autonomous AI agent or backend service.
- **On-chain guardrails enforced on every agent spend:**
  - `lovelace_spending_limit` — strict per-transaction cap.
  - `lovelace_spending_period_limit` — rolling daily/weekly budget cap (stateful `SpendingPeriodState`).
  - `spending_window` — mandatory cooldown between spends (stops infinite-loop agent drains).
  - `full_recipient_allow_list` — restricts the agent to pre-approved vendor/API addresses only.
  - `fee_cap` + `protocol_fee_guard` — caps network fees and enforces global `pause_protocol` kill switch + protocol fee.
- Even if the AI agent is prompt-injected, bugged, or its key is compromised, Plutus rejects any transaction violating its on-chain guardrails, and the company admin can revoke/update permissions or close the card at any time.

---

## 6. Security Invariants & Threat Model

| # | Threat | Mitigation in Citax Vault |
|---|---|---|
| 1 | **Double Satisfaction** (spending 2 vaults or 2 escrows with 1 payout/fee output) | Both `protocol_fee_guard` (`FeeTag { wallet_policy, wallet_token_name }`) and `milestone_escrow` (`EscrowPayoutTag { escrow_ref }`) bind payout and fee outputs with unique inline datum tags. |
| 2 | **Fake Settings / Fee Bypass** (attacker supplies fake Settings UTxO with `fee_bps = 0` or `pause = False`) | `settings_policy` and `settings_token_name` are **compile-time validator parameters**, authenticated by the one-shot Settings NFT. |
| 3 | **Unauthorized Rule Deregistration** (attacker unregisters `protocol_fee_guard` during a `Spend`) | `protocol_fee_guard.publish` only permits `UnregisterCredential` when the Wallet NFT is burned (`Close`) or removed from the continuation `WalletDatum.spenders` (which requires `Smart Wallet` `admin` authorization via `UpdatePermissions`). |
| 4 | **Wrong End of Validity Window** (early refund using `upper_bound` instead of `lower_bound`) | `milestone_escrow` `Refund` strictly verifies `finite_lower_bound >= datum.deadline`. |
| 5 | **Admin Lockout / Trapped Funds** (malicious or accidental global pause traps escrowed money) | `milestone_escrow` `Refund` deliberately bypasses `pause_protocol` once `deadline` passes. |
| 6 | **Compromised Operator Key** (employee or bot tries to drain company funds) | Operating Smart Accounts isolate small budgets with `threshold = 1` + on-chain `lovelace_spending_limit`, `lovelace_spending_period_limit`, `spending_window`, and `full_recipient_allow_list` that only the `admin` can change. |
| 7 | **Excessive Fee Extraction** (compromised protocol admin sets 100% fee) | Hard on-chain cap `fee_bps <= 500` (max 5%) enforced in both `protocol_fee_guard` and `milestone_escrow`. Negative `fee_bps` / `min_fee_lovelace` (which would waive the fee) are rejected by the same read. |
| 8 | **Forged Settings variants** (attacker-minted NFT under another policy, right policy with another token name, forgery listed before the real UTxO, real Settings spent as a regular input) | `get_settings_datum` matches only `reference_inputs` holding exactly the compiled `(settings_policy, settings_token_name)` NFT (`has_nft_strict`); forgeries are never selected, and a missing real Settings fails the transaction. |
| 9 | **Look-alike destination** (fee or payout sent to the right payment key with the attacker's stake credential, untagged, or tagged via datum hash) | Destinations are compared as full `Address` values (payment + stake credential) and the tag must be an **inline** datum equal to the expected tag. |
| 10 | **Split payment** (fee or payout spread over several smaller outputs) | Outside the `payee == fee_collector` branch, one single output must carry the full fee and one the full payout. |
| 11 | **Guard removal or tampering during Spend** (drop `protocol_fee_guard` from the continuation `spenders`, or rewrite its state) | `reference_withdraw` requires the guard to stay listed with the canonical stateless `0` on both the wallet input and the continuation output. |
| 12 | **Value underflow** (`amount_lovelace <= 0`, or an amount so small the fee would consume it) | `amount_lovelace > 0` and `amount_lovelace - fee > 0` are required, so Approve can never route the whole escrow to fees. |

Each row is exercised by an attack test (`fail_*`) next to a passing baseline that differs only in the attack, plus property tests over random amounts / `fee_bps` / validity ranges (`prop_*`) in `on-chain/validators/*.ak`.

#### Known limitations (not exploitable by third parties)

L1 and L2 are **fixed** (Approve requires the exact locked value; amount checks moved into Approve) and pinned by `fail_approve_overfunded_*`, `fail_approve_escrow_holding_extra_token` and `pass_refund_*` tests. The hardened `milestone_escrow` build was redeployed and verified live on Preprod (`4995766ffcece2539acbcbf4bf5f93680ea01c0fabd72fca69080dec`, Approve tx `66b39efb…`, Refund-while-paused tx `34175008…`). L3 and L4 remain documented and pinned by `known_limitation_*` tests.

| # | Limitation | Who can trigger it | Proposed fix (post-hackathon) |
|---|---|---|---|
| L1 (fixed) | **Escrow surplus is approver-controlled.** Approve binds outputs to `datum.amount_lovelace`, not to the locked value; lovelace above it and any native tokens in the escrow UTxO go wherever the approver (payer **or** arbiter) sends them. | Only matters if the creator over-funds the UTxO. Off-chain `lockEscrow` locks exactly `amount_lovelace` (lovelace only). | Require `own_input.output.value == from_lovelace(datum.amount_lovelace)`, or compute the payout from the locked lovelace. |
| L2 (fixed) | **Under-funded or zero-amount escrow is stuck.** The `amount > 0` and `locked >= amount` checks run before the redeemer, so such a UTxO can be neither approved nor refunded. A UTxO without a datum is also unspendable. | Only the creator, by locking a malformed datum. Off-chain validates the amount before locking. | Move both checks into the `Approve` branch so `Refund` only needs payer authorization and the deadline. |
| L3 | **Refund destination is unconstrained**, and script authorizers (`payer` / `arbiter` as `Script`) are satisfied by the mere presence of their withdraw-0. | The payer itself (refunding its own funds), or whoever can make the payer's script withdraw succeed. | Script payers must use an authorizing script that checks the refund destination; optionally require Refund outputs to the payer's address. |
| L4 | **Informational:** in `protocol_fee_guard`, a vault payment to `fee_collector` itself that carries the `FeeTag` also counts as the fee (the treasury receives `payout`, not `payout + fee`). | Only the vault signers, and only when paying the protocol treasury. | Not needed: the guard has no on-chain notion of the intended payment amount. |

---

### 6.1 Spec ↔ Test Traceability Matrix (`C1–C20` Accepted / `R1–R25` Rejected)

Every protocol guarantee is traced below to automated tests across **95 Aiken tests (1,085 checks)** and **46 off-chain Vitest tests** (2 of them Yaci DevKit E2E suites). Companion red-team analysis: [`spec/threat-model.md`](./threat-model.md) (`V1–V14`).

#### Required Accepted Paths (`C1–C20` — Must Pass)

| ID | Specification Requirement | Automated Test (`file:test_name`) |
|---|---|---|
| **C1** | Vault spend with percentage fee (`> min_fee_lovelace`) & inline `FeeTag` | `protocol_fee_guard.ak:pass_spend_with_exact_percentage_fee` |
| **C2** | Vault spend with small outflow enforces `min_fee_lovelace` floor (`1.5 ADA`) | `protocol_fee_guard.ak:pass_spend_with_min_fee_floor` |
| **C3** | Vault spend when `fee_bps == 0` requires no fee output | `protocol_fee_guard.ak:pass_spend_zero_fee_bps` |
| **C4** | Deposit-only / non-outflow vault tx requires no fee output | `protocol_fee_guard.ak:pass_deposit_only_needs_no_fee` |
| **C5** | Two vaults spending in 1 tx succeed when each pays its own tagged `FeeTag` | `protocol_fee_guard.ak:pass_two_wallets_each_pay_own_tagged_fee` |
| **C6** | CIP-69 `publish`: register `protocol_fee_guard` during Smart Wallet `Mint` | `protocol_fee_guard.ak:pass_publish_register_on_mint` |
| **C7** | CIP-69 `publish`: unregister `protocol_fee_guard` during Smart Wallet `Close` | `protocol_fee_guard.ak:pass_publish_unregister_on_close` |
| **C8** | Property: `protocol_fee_guard` accepts exact fee for random outflows & `fee_bps` | `protocol_fee_guard.ak:prop_guard_accepts_exact_fee_for_any_outflow_and_bps` |
| **C9** | `milestone_escrow.Approve` authorized by `payer` key | `milestone_escrow.ak:pass_approve_by_payer` |
| **C10** | `milestone_escrow.Approve` authorized by `arbiter` key | `milestone_escrow.ak:pass_approve_by_arbiter` |
| **C11** | `milestone_escrow.Approve` & `Refund` authorized by `Script` credential (`withdraw-0`) | `milestone_escrow.ak:pass_approve_by_script_credential_withdraw_zero`, `pass_refund_script_payer_with_withdraw_zero` |
| **C12** | `milestone_escrow.Approve` when `payee == fee_collector` with full `net + fee` | `milestone_escrow.ak:pass_approve_payee_equals_collector_full_amount` |
| **C13** | Two escrows approved in 1 tx succeed with distinct `EscrowPayoutTag` outputs | `milestone_escrow.ak:pass_approve_two_escrows_each_with_own_tagged_outputs` |
| **C14** | `milestone_escrow.Approve` when `fee_bps == 0` requires no fee output; allowed after deadline | `milestone_escrow.ak:pass_approve_zero_fee_bps_needs_no_fee_output`, `pass_approve_after_deadline_is_allowed` |
| **C15** | Escape Hatch: `milestone_escrow.Refund` succeeds after `deadline` even when `pause_protocol == True` | `milestone_escrow.ak:pass_refund_after_deadline_even_when_paused` |
| **C16** | `milestone_escrow.Refund` handles exact inclusive & exclusive boundary timestamps | `milestone_escrow.ak:pass_refund_at_exact_deadline_inclusive`, `pass_refund_exclusive_lower_bound_one_ms_before_deadline`, `prop_escrow_refund_accepts_any_lower_bound_at_or_after_deadline` |
| **C17** | `milestone_escrow.Refund` never traps overfunded, underfunded, or zero-amount UTxOs | `milestone_escrow.ak:pass_refund_overfunded_escrow`, `pass_refund_underfunded_escrow`, `pass_refund_zero_amount_escrow` |
| **C18** | Property: `compute_fee` respects floor, bps, monotonicity, and zero/negative safety | `protocol_settings.ak:fuzz_compute_fee_respects_floor_and_bps`, `fuzz_compute_fee_monotonic_in_amount`, `fuzz_compute_fee_zero_or_negative_amount` |
| **C19** | Off-chain SDK compiles 10-employee atomic batch payroll & L1-safe `< 16 KB` AI Agent profile | `off-chain/src/vault.test.ts` (`compiles a 10-employee batch...`, `builds the L1-safe inline AI Agent profile...`) |
| **C20** | Off-chain SDK round-trips `ProtocolSettings`, `EscrowDatum`, `VestingDatum` & MCP agent tools | `off-chain/src/protocol-settings.test.ts`, `escrow.test.ts`, `payroll.test.ts`, `mcp.test.ts`, `contract.integration.test.ts` |

#### Required Rejected / Attack Paths (`R1–R25` — Must Fail)

| ID | Attack / Invariant Violation | Threat | Automated Test (`file:test_name`) |
|---|---|---|---|
| **R1** | Vault spend while `ProtocolSettings.pause_protocol == True` | V10 | `protocol_fee_guard.ak:fail_spend_when_paused` |
| **R2** | Vault spend missing fee output or underpaying fee by >= 1 lovelace | V6 | `protocol_fee_guard.ak:fail_spend_missing_fee_output`, `fail_spend_underpaid_fee`, `prop_guard_rejects_any_fee_shortfall` |
| **R3** | Vault fee sent to attacker address or hijacked stake credential | V6 | `protocol_fee_guard.ak:fail_spend_fee_paid_to_attacker_address`, `fail_spend_fee_to_collector_key_with_attacker_stake_credential` |
| **R4** | Vault fee untagged, tagged with `DatumHash` (not inline), or split across 2 outputs | V6 | `protocol_fee_guard.ak:fail_spend_fee_output_without_tag`, `fail_spend_fee_tag_as_datum_hash_not_inline`, `fail_spend_fee_split_across_two_tagged_outputs` |
| **R5** | Vault double satisfaction: wrong `FeeTag` or 2 vaults sharing 1 fee output | V2 | `protocol_fee_guard.ak:fail_spend_double_satisfaction_wrong_tag`, `fail_spend_fee_tag_for_other_wallet_credential`, `fail_two_wallets_share_one_fee_output_double_satisfaction` |
| **R6** | Vault spend with forged `ProtocolSettings` (wrong policy, wrong token name, listed first, or spent input) | V5 | `protocol_fee_guard.ak:fail_spend_fake_settings_nft`, `fail_spend_forged_settings_zero_fee_wrong_policy`, `fail_spend_forged_settings_right_policy_wrong_token_name`, `fail_spend_forged_settings_listed_first_cannot_override_real`, `fail_spend_settings_as_spent_input_not_reference` |
| **R7** | Vault spend with confiscatory `fee_bps > 500` or negative fee settings | V10 | `protocol_fee_guard.ak:fail_spend_excessive_fee_bps_cap`, `fail_spend_negative_fee_bps_settings`, `fail_spend_negative_min_fee_settings` |
| **R8** | CIP-69 `publish`: unregister `protocol_fee_guard` during `Spend` or delegate credential | V9 | `protocol_fee_guard.ak:fail_publish_unregister_during_spend`, `fail_publish_delegate_rejected` |
| **R9** | Vault spend stripping `protocol_fee_guard` or tampering its state in continuation | V9 | `protocol_fee_guard.ak:fail_spend_guard_removed_from_continuation_spenders`, `fail_spend_guard_state_tampered_in_continuation` |
| **R10** | `milestone_escrow.Approve` by unauthorized stranger | V11 | `milestone_escrow.ak:fail_approve_by_stranger` |
| **R11** | `milestone_escrow.Approve` while `pause_protocol == True` | V10 | `milestone_escrow.ak:fail_approve_when_paused` |
| **R12** | `milestone_escrow.Approve` without Settings ref input or with forged Settings (zero fee / unpaused) | V5 | `milestone_escrow.ak:fail_approve_without_settings_reference_input`, `fail_approve_forged_settings_zero_fee`, `fail_approve_forged_unpaused_settings_cannot_override_real_pause` |
| **R13** | `milestone_escrow.Approve` with `fee_bps > 500` | V10 | `milestone_escrow.ak:fail_approve_excessive_fee_bps_cap` |
| **R14** | Escrow double satisfaction: wrong `OutputReference`, 2 escrows sharing 1 payout, or untagged big output | V1 | `milestone_escrow.ak:fail_approve_double_satisfaction_wrong_ref`, `fail_approve_two_escrows_one_payout_double_satisfaction`, `fail_approve_two_escrows_untagged_big_output_double_satisfaction` |
| **R15** | Escrow self-double-satisfaction (`payee == fee_collector`) single or multi-escrow | V4 | `milestone_escrow.ak:fail_approve_self_double_satisfaction_payee_equals_collector`, `fail_approve_payee_equals_collector_two_escrows_share_outputs` |
| **R16** | Escrow payout redirected to attacker address or hijacked stake credential | V6 | `milestone_escrow.ak:fail_approve_payout_redirected_to_attacker_address`, `fail_approve_payout_to_payee_key_with_attacker_stake_credential` |
| **R17** | Escrow payout untagged, `DatumHash`, split across 2 outputs, or underpaid by >= 1 lovelace | V6 | `milestone_escrow.ak:fail_approve_payout_without_tag`, `fail_approve_payout_tag_as_datum_hash_not_inline`, `fail_approve_payout_split_across_two_tagged_outputs`, `fail_approve_underpaid_payout_by_one_lovelace`, `prop_escrow_rejects_any_payout_shortfall` |
| **R18** | Escrow missing fee output, underpaid fee, or fee sent to attacker | V6 | `milestone_escrow.ak:fail_approve_missing_fee_output`, `fail_approve_underpaid_fee`, `fail_approve_fee_paid_to_attacker_address` |
| **R19** | Escrow spend without datum, zero/negative `amount`, or fee underflow (`amount <= min_fee`) | V7 | `milestone_escrow.ak:fail_spend_without_datum`, `fail_approve_zero_amount_datum`, `fail_approve_negative_amount_datum`, `fail_approve_amount_not_above_min_fee_underflow` |
| **R20** | Escrow `Approve` on underfunded UTxO, overfunded surplus UTxO, or extra native token | V7 | `milestone_escrow.ak:fail_approve_insufficient_locked_utxo`, `fail_approve_overfunded_escrow_surplus_to_approver`, `fail_approve_escrow_holding_extra_token` |
| **R21** | Escrow `Refund` by unauthorized actor (`arbiter`, `payee`, no signature, or wrong script withdrawal) | V11 | `milestone_escrow.ak:fail_refund_by_arbiter`, `fail_refund_by_payee`, `fail_refund_without_any_signature`, `fail_refund_script_payer_without_withdraw_zero`, `fail_refund_script_payer_with_other_script_withdrawal` |
| **R22** | Escrow early `Refund` using `upper_bound` or `NegativeInfinity` lower bound | V8 | `milestone_escrow.ak:fail_refund_before_deadline_using_upper_bound`, `fail_refund_unbounded_before` |
| **R23** | Escrow early `Refund` off-by-1ms (`Inclusive` at `deadline - 1`, `Exclusive` at `deadline - 2`, fuzz) | V8 | `milestone_escrow.ak:fail_refund_inclusive_lower_bound_one_ms_before_deadline`, `fail_refund_exclusive_lower_bound_two_ms_before_deadline`, `prop_escrow_refund_rejects_any_lower_bound_before_deadline`, `protocol_settings.ak:fuzz_is_after_or_at_strictly_checks_lower_bound` |
| **R24** | Off-chain rejects unsafe AI Agent Card configs, invalid `ProtocolSettings` bounds & bad vesting schedules | V12/V14 | `off-chain/src/vault.test.ts`, `protocol-settings.test.ts`, `payroll.test.ts` |
| **R25** | Off-chain rejects empty / >25 / non-positive batch payrolls & unauthorized MCP agent overspends | V14 | `off-chain/src/vault.test.ts`, `off-chain/src/mcp.test.ts` |

---

## 7. Out of Scope (MVP — 3-Day Hackathon)

- Full DAO token-weighted voting UI (the protocol is designed so a `DAO` credential from `ContractsLibrary` can replace the key-based `admin` post-hackathon without changing validator architecture).
- Fiat on/off-ramps or custodial key management (100% non-custodial CIP-30).
- Multi-asset native token fees in `protocol_fee_guard` (MVP charges fees in lovelace/ADA; native tokens can still be held/transferred in vaults and vesting schedules).
- Mainnet deployment (MVP deploys and runs end-to-end on **Cardano Preprod** + local **Yaci DevKit** devnet).

---

## 8. Roadmap to Mainnet & DAO Governance

### 8.1 Transitioning `ProtocolSettings` to `ContractsLibrary DAO` Governance (Zero Validator Rewrite)

In the Hackathon MVP on Preprod, `ProtocolSettings` (`fee_bps`, `min_fee_lovelace`, `fee_collector`, `pause_protocol`) is authorized by a single admin key with `applyDelay = 0` for rapid testing. Because `ContractsLibrary`'s `Settings` primitive accepts any pluggable authorization `Credential`, mainnet decentralization requires **zero changes to `protocol_fee_guard.ak` or `milestone_escrow.ak`**:

1. **Phase 1 (Pre-Mainnet / Launch):** Deploy `ProtocolSettings` with a **3-of-5 security council Smart Wallet** as the `Settings` authorization credential and a mandatory **`applyDelay = 48h` timelock** (`propose → 48h public notice → apply`), giving every treasury team time to audit any fee or pause change before it activates.
2. **Phase 2 (DAO Governance via `ContractsLibrary DAO`):** Migrate `ProtocolSettings` authority to a **`ContractsLibrary DAO`** credential so protocol stakeholders vote on-chain on:
   - Adjusting `fee_bps` (always bounded by the immutable on-chain ceiling `<= 500 bps` / 5%),
   - Updating `fee_collector` (e.g., routing protocol fees to a community-governed DAO treasury),
   - Triggering or lifting `pause_protocol` (while `milestone_escrow.Refund` always remains pause-immune after `deadline`).
3. **Emergency Guardian (Asymmetric Safety):** Optionally pair the DAO with a scoped pause-only guardian while keeping `unpause` and fee changes strictly behind DAO quorum + timelock.

### 8.2 Mainnet Engineering Milestones

| Milestone | Scope | Status |
|---|---|---|
| **M0 — Hackathon MVP (Dec 2026)** | `protocol_fee_guard`, `milestone_escrow`, 95 Aiken tests (1,085 checks), **CIP-33 5-guardrail vault live on Preprod (`1,456 B` mint / `1,656 B` spend)**, Mini MCP Server, Rust coordinator, Cloudflare Workers PWA | **Done** |
| **M1 — External Audit & Library Pin (Q1 2027)** | Independent Aiken audit of `protocol_fee_guard.ak`, `milestone_escrow.ak`, and the stable `ContractsLibrary v1.x` release; formal property proofs for `V1–V14` | Planned |
| **M2 — Stablecoin Payroll & Native SPO Staking (Q1–Q2 2027)** | Multi-asset (`USDM`/`DJED`) protocol fee support, `payroll_stream_guard` datum validation (closing `V12`), and one-click SPO delegation for self-funding treasuries | Planned |
| **M3 — Mainnet Launch & Catalyst Cohort (Q2 2027)** | Mainnet deployment under 3-of-5 timelocked `ProtocolSettings` → `ContractsLibrary DAO` governance, onboarding first 10 Project Catalyst funded teams | Planned |


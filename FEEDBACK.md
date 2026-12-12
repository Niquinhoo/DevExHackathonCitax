# DevEx Feedback & Friction Log

Real developer-experience notes collected by **Team Citax** while building **Citax Vault** during the **Cardano DevX Hackathon** (December 10–13, 2026).

**Environments:** Windows 11 + WSL2 Ubuntu & Linux/macOS, `cardano-init 0.6.1` (`--contracts-library`), `Aiken v1.1.24`, Node 22, `MeshJS v2.0.1`, `contracts-library-aiken v0.2.0`, `@contracts-library/meshjs v0.2.0`, `Yaci DevKit 0.12.0`, Rust `1.85+` (Axum 0.8), `just 1.40+`.

---

## What Worked Great

- **`cardano-init` interface contract (`blueprint/plutus.json` + `.env` + `Justfile`):** Let a 3-person team work in parallel across Aiken, MeshJS, Rust, and React with zero cross-directory glue code.
- **`ContractsLibrary v0.2.0` composability:** Plugging our custom `protocol_fee_guard` (`withdraw-0` + CIP-69 `publish`) into the precompiled `Smart Wallet`, while reusing `Settings` and `Linear Vesting`, saved days and kept our custom on-chain footprint small and auditable.
- **Yaci DevKit E2E:** Caught real Cardano L1 issues (`data_hash` serialization and the 16 KB transaction size limit) locally before touching Preprod.

---

## Friction Log

| # | Tool / Library | What we tried | What happened | Time lost | Concrete suggestion |
|---|---|---|---|---|---|
| 1 | `cardano-init --contracts-library` | Generated the project and checked version pins | `on-chain/aiken.toml` pinned `contracts-library-aiken` **v0.1.0**, while `off-chain/package.json` pinned `@contracts-library/meshjs` **v0.2.0**. | ~10 min | Keep Aiken and npm template pins synchronized in CI before each release. |
| 2 | `contracts-library` (`Settings`) | Launched multi-field `ProtocolSettings` (4 fields) and `WalletConfig` (2 fields) | `settingsTypedScript` silently expects a 1-field `Constr(0, [_])` datum; multi-field settings require untyped `settingsScript`. | ~35 min | Highlight the 1-field constraint of `settingsTypedScript` vs untyped `settingsScript` in the Settings README and TypeScript JSDoc. |
| 3 | `contracts-library` (`Smart Wallet`) | Registered a custom `withdraw-0` rule (`protocol_fee_guard`) | CIP-69 requires every `Smart Wallet` withdrawal rule to implement both `withdraw` and `publish` (`reference_withdraw` / `reference_publish`); missing `publish` fails at registration time. | ~25 min | Ship a minimal 20-line custom `withdraw-0` rule starter in `contracts-library-aiken` showing both handlers. |
| 4 | `@contracts-library/meshjs` + Cardano L1 | Registered `Smart Wallet` + `protocol_fee_guard` + all 5 built-in guardrails inline in 1 tx | Transaction reached **20,013 bytes** (`TX_TOO_LARGE > 16,384 B`). We built an L1-safe inline budget (`<= 2` extra rules + `protocol_fee_guard` = **13,856 bytes**, verified live on Preprod) then shipped all 5 rules via CIP-33 reference scripts (Preprod mint **1,456 B**, spend **1,656 B**), which meant rebuilding `walletMintParts` by hand: its `registerScripts` only takes attached scripts. | ~60 min | Expose a first-class **CIP-33 Reference Script** helper in `@contracts-library/meshjs` for multi-rule Smart Wallets, plus a byte-budget warning when chaining >2 inline rules. |
| 5 | `Yaci DevKit` (Yaci Store) | Built a transaction spending a `Smart Wallet` UTxO carrying an inline datum | Yaci Store reported a `data_hash` that did not match the inline datum bytes, causing MeshJS tx building to fail. Fixed by normalizing inline datum hashes in `off-chain/src/node.ts`. | ~40 min | Compute `data_hash` directly from stored inline datum bytes in Yaci Store rather than re-encoding. |
| 6 | `Koios` (Browser PWA) | Queried `preprod.koios.rest` directly from a browser SPA (`localhost` / PWA) | Browser requests hit CORS (`MissingAllowOriginHeader`), making balances transiently render as `0 ADA`. Solved with a Cloudflare Worker proxy (`front-react-vite/worker`) forwarding to Demeter/Blockfrost. | ~25 min | Mention browser CORS limits in `cardano-init` / provider docs and recommend a lightweight server/Worker proxy for dApp frontends. |
| 7 | `contracts-library` (`min-UTxO`) | Paid small protocol fees (`0.50%`) and locked token/datum outputs | Small percentage fees would produce unspendable dust outputs below Cardano's `min-UTxO`. Enforced an on-chain `1.5 ADA` floor in `protocol_fee_guard` and `3 ADA` floor on vault creation. | ~15 min | Document recommended `minUtxoLovelace` floors for script outputs with inline datums, or compute via Mesh's ledger helper by default. |
| 8 | Windows + WSL2 + `aikup` / `just` | Installed toolchain on Windows from a shared IP | `just` recipes assume POSIX shell (requiring WSL on Windows), and `aikup` / `just.systems` hit GitHub API rate limits (403) on shared IPs. Worked around by downloading release tarballs directly into WSL `~/.local/bin`. | ~30 min | Document a Windows + WSL quick-start note and a no-API-rate-limit release-URL fallback in `cardano-init doctor`. |

---

## Notes on AI-Assisted Development

Team Citax used AI coding agents (**Antigravity** and **Claude Code**) coordinated via a shared task board, always anchored to `AGENTS.md` and `spec/citax-vault.md`.

- **Where AI accelerated us most:** Translating our protocol specification into Aiken validators and property/fuzz tests (`aiken-lang/fuzz`), wiring MeshJS v2 builders against `blueprint/plutus.json`, and building the Rust Axum multisig coordinator and React Bento PWA in parallel.
- **Where human & adversarial verification was essential:** Catching real L1 constraints (the 16 KB inline rule ceiling, `payee == fee_collector` self-double-satisfaction in `milestone_escrow`, exact locked-value checks on `Approve`, and Yaci's inline `data_hash` mismatch). Every security invariant was validated with explicit failing/attack tests (95 Aiken tests / 1,085 checks) and live transactions on Cardano Preprod.

# Citax Vault — 90-second Demo Script

Backup recording of the live demo, run on **Cardano Preprod** from the public URL.

- **Front:** https://citax-front.nicotrib699.workers.dev
- **API:** https://citax-api.nicotrib699.workers.dev/health
- **Video (full 90s E2E on Cardano Preprod, all 6 scenes with real wallets):** [90s · 1080p](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-90s-1080p.mp4) · [90s · 720p](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-90s-720p.mp4) · [1x real-time · 1080p](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-full-1080p.mp4) · [poster](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-full-poster.jpg)
- **Video (wallet-free walkthrough, scenes 4–6):** [1080p](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-1080p.mp4) · [720p](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-720p.mp4) · [poster](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-poster.jpg)

## On-chain Preprod transactions shown in the recording

| Step | Action | Cardanoscan (Preprod) |
|---|---|---|
| 1a | Create 2-of-3 vault (`vault-1a26b55767d-4`) | [`d35dfac1…27fd6b`](https://preprod.cardanoscan.io/transaction/d35dfac1a46c10bd757f246f9df31d68f2c3adaaae7445d1b61d2f450227fd6b) |
| 1b | Deposit 60 tADA into vault | [`e7df8dae…7e334d`](https://preprod.cardanoscan.io/transaction/e7df8dae49598243f196cda13114c98c62c0a20f3fd9733bef00162d987e334d) |
| 2 | Multisig 2-of-3 spend (10 tADA, Partner A + Partner B) | [`aebab223…4e2a67`](https://preprod.cardanoscan.io/transaction/aebab223cd05121ed55a4bb9a79707765469741578110ecb10618fe2954e2a67) |
| 3a | Fund Linear Vesting payroll stream (20 tADA, 2-of-3) | [`bfbc0c3f…00c5a0`](https://preprod.cardanoscan.io/transaction/bfbc0c3faf13cc834a77a7c23de4331a18775810349958305e83e957ce00c5a0) |
| 3b | Employee on-chain Vesting Claim | [`9b3d2745…59010d`](https://preprod.cardanoscan.io/transaction/9b3d2745f2572a8194440d073ced19d5a6e9e29d853c6c410be492fae459010d) |
| 5 | Public Audit (no wallet connected) | [/audit/vault-1a26b55767d-4](https://citax-front.nicotrib699.workers.dev/audit/vault-1a26b55767d-4) |

## Setup (before recording, off camera)

- Two **test** wallets on Preprod: Lace (partner A) and Eternl (partner B), both funded from the faucet. A third test address for the employee.
- Browser zoom at 100%, wallet extensions pinned, Cardanoscan Preprod open in a second tab.
- Never show a seed phrase, a password or the wallet's settings screen.

## Script (total 90 s)

| # | Time | On screen | Voice-over |
|---|---|---|---|
| 1 | 0:00–0:15 | Landing → **Bóvedas** → preset **Startup Treasury (2-de-3)** → sign with Lace → deposit 100 tADA. | "A startup treasury in one click: a 2-of-3 Smart Wallet on Cardano, guarded by our protocol fee and pause rules." |
| 2 | 0:15–0:35 | **Pagos** → partner A proposes a payment → **Firmas** shows 1/2 → switch to Eternl, partner B signs → submit → open the tx on Cardanoscan. | "No single key moves funds. Partner A proposes, partner B co-signs, and the vault pays in one atomic transaction." |
| 3 | 0:35–0:50 | **Pagos** → fund a payroll stream for the employee → employee view shows the stream → **Claim**. | "Payroll streams straight from the treasury. The employee claims what has vested, no spreadsheet, no custodian." |
| 4 | 0:50–1:10 | Preset **Employee / AI Agent Card (1-de-1)** → Pre-Flight: *Prompt Injection · Sobregasto* and *Desvío a atacante* → both rejected; the legitimate invoice goes through. | "An AI agent gets a card, not the treasury. Overspend or pay an unknown address and the chain itself says no, even if the agent is compromised." |
| 5 | 1:10–1:25 | Open `/audit/<vault-id>` in a private window, no wallet connected. | "Anyone can audit the vault: members, rules and every movement, without connecting a wallet." |
| 6 | 1:25–1:30 | Back to the dashboard, logo. | "Citax Vault: Safe and Sablier, natively on Cardano." |

## Recording notes

- OBS, 1920×1080, 30 fps; cut waiting time for confirmations (each takes about 20 s on Preprod).
- Scenes 4–6 and a read-only tour of every tab can be recorded without a wallet (`npm run record`), and the full 6-scene Preprod flow can be recorded end-to-end with real Preprod test keys via a Node CIP-30 bridge (`npm run record:full`, keys never enter the browser): see [`recording/`](recording/README.md).
- If one step fails on Preprod, record it again; do not stage a fake success.
- Upload the video outside the repo (it is too heavy to commit) and replace the _pending_ line above with the link.

# Citax Vault — 90-second Demo Script

Backup recording of the live demo, run on **Cardano Preprod** from the public URL.

- **Front:** https://citax-front.nicotrib699.workers.dev
- **API:** https://citax-api.nicotrib699.workers.dev/health
- **Video (full, with wallets):** _pending: link added after recording (unlisted YouTube or public Drive)_
- **Video (wallet-free walkthrough, scenes 4–6):** [1080p](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-1080p.mp4) · [720p](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-720p.mp4) · [poster](https://pub-3b1e31fca64a41c5a705e09a6e2d8f84.r2.dev/demo/citax-demo-poster.jpg)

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
- Scenes 4–6 and a read-only tour of every tab can be recorded without a wallet, at several resolutions (720p to 4K, plus a vertical mobile cut): see [`recording/`](recording/README.md). Only scenes 1–3, which sign real transactions, need OBS and the two wallets.
- If one step fails on Preprod, record it again; do not stage a fake success.
- Upload the video outside the repo (it is too heavy to commit) and replace the _pending_ line above with the link.

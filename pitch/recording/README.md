# Demo recording

Scripted recording of the wallet-free part of the [90-second demo](../demo-script.md), run against the
public URL on Cardano Preprod. One MP4 per resolution profile, plus a chapters file with each scene's start
time for editing.

## What it records

| # | Scene | Demo script |
|---|---|---|
| 1 | Home: 2-of-3 treasury on Preprod, balance, recent movements | intro |
| 2 | AI Agent Card sandbox: the "Prompt-Injection Proof" sequence (legit invoice approved, overspend and redirect blocked by L1) | scene 4 |
| 3 | Signatures inbox (2-of-3 multisig) | scene 2, read-only |
| 4 | Payments: payroll batch, vesting streams, milestone escrows | scene 3, read-only |
| 5 | Vaults: one-click presets and the self-funding staked treasury | scene 1, read-only |
| 6 | Public audit `/audit/<vault-id>` with no wallet connected | scene 5 |
| 7 | Closing shot on the dashboard | scene 6 |

Scenes 1–3 of the demo script **sign real transactions** (create a vault, co-sign a payment, claim a
stream). They can either be recorded by hand with OBS using Lace and Eternl on Preprod, or run
end-to-end with `npm run record:full` (`record-full.mjs`), which bridges real Preprod test wallets
from `MNEMONIC` / `off-chain/.env` into standard CIP-30 (`window.cardano.{lace,eternl,nami}`) while
keeping keys strictly in Node (never in the page or video) and pausing capture during ~20 s Preprod
block confirmations.

## Run

Requirements: Node 20+, Google Chrome, `ffmpeg` on `PATH`.

```bash
cd pitch/recording
npm install
npm run record                      # wallet-free tour (1080p)
npm run record -- 1080p 4k mobile   # several profiles in one run
npm run record:full                 # full 6-scene Preprod E2E + 1080p recording (requires Preprod MNEMONIC)
```

Output goes to `pitch/recording/out/` (git-ignored; upload the videos outside the repo):

- `citax-demo-<profile>.mp4`: H.264, 30 fps, CRF 16, `yuv420p`, `faststart`
- `citax-demo-<profile>.chapters.txt`: start time of each scene

## Web version

The masters are encoded for editing (CRF 16). For the web, re-encode at CRF 24 with a keyframe
every 5 s (so the player can seek), no audio track, and `faststart` so playback begins before the
whole file downloads. The 1080p cut drops to about 2 MB with SSIM 0.997 against the master.

```bash
cd pitch/recording/out && mkdir -p web
web() { ffmpeg -y -i citax-demo-1080p.mp4 -an $1 -c:v libx264 -preset veryslow -crf $2 -tune stillimage \
  -profile:v high -level $3 -pix_fmt yuv420p -maxrate $4 -bufsize $5 -g 150 -keyint_min 30 -movflags +faststart $6; }
web "" 24 4.1 3M 6M web/citax-demo-1080p.mp4
web "-vf scale=1280:-2" 25 4.0 1.5M 3M web/citax-demo-720p.mp4
ffmpeg -y -ss 7 -i citax-demo-1080p.mp4 -frames:v 1 -vf scale=1280:-2 -q:v 3 web/citax-demo-poster.jpg
```

```html
<video controls preload="metadata" poster="citax-demo-poster.jpg" playsinline>
  <source src="citax-demo-1080p.mp4" type="video/mp4" media="(min-width: 1280px)">
  <source src="citax-demo-720p.mp4" type="video/mp4">
</video>
```

## Profiles

| Profile | Output | Layout | Capture |
|---|---|---|---|
| `720p` | 1280×720 | 1280 CSS px | screencast |
| `1080p` | 1920×1080 | 1280 CSS px, zoom 1.5 | screencast |
| `1440p` | 2560×1440 | 1280 CSS px, zoom 2 | screencast |
| `4k` | 3840×2160 | 1280 CSS px, zoom 3 | screencast |
| `mobile` | 1170×2532 (vertical) | 390 CSS px, DPR 3 | screenshots |

Every desktop profile shows the same laptop-sized layout, with text rasterized at the output
resolution instead of the UI shrinking on a large canvas. Chrome's screencast ignores
`deviceScaleFactor`, so desktop profiles use a full-size viewport with CSS `zoom` (the app's widest
breakpoint is 1120 px, so the layout does not change). On mobile, zoom would make media queries see
the full width and switch to the desktop layout, so it uses a real DPR 3 viewport and screenshots.

**Capture rate.** The screencast only delivers frames as fast as Chrome can encode them, so it
drops with resolution. Measured on the dev machine: `1080p` about 16 fps, `mobile` about 18 fps, but
`1440p` about 8 fps and `4k` about 7 fps. The output is always 30 fps (frames are held), so
static shots look perfect at every size, but scrolls stutter at 1440p and 4K. Use `1080p` for the
submission video and `mobile` for a vertical cut. For true 4K, record a real 4K screen with OBS.

## Options

| Variable | Default | Use |
|---|---|---|
| `BASE_URL` | `https://citax-front.nicotrib699.workers.dev` | Record a local build (`http://localhost:5173`) or another deploy |
| `AUDIT_VAULT` | `vault-citax-catalyst` | Vault shown on the public audit page |

## How it works

Chrome's screencast (CDP `Page.startScreencast`) sends a high-quality JPEG every time the page
repaints. The frames are resampled to a constant 30 fps and encoded once with `libx264`. This avoids the low-bitrate VP8
that Playwright's built-in `recordVideo` produces. Headless Chrome draws no pointer, so the script adds a
small cursor that moves to each element before clicking.

If a scene fails (for example the API is waking from a cold start), run the profile again: the recording
uses live Preprod data, and nothing is staged.

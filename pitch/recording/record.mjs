// Records the wallet-free part of the demo (pitch/demo-script.md scenes 4-6 plus a read-only tour)
// against the public URL, once per resolution profile. Scenes that need a wallet signature
// (create vault, co-sign, claim) stay manual: they need a person with Lace/Eternl.
//
// Usage: npm run record -- [profile ...]   (default: 1080p)
//        BASE_URL=http://localhost:5173 npm run record -- 4k mobile
import { chromium } from "playwright-core";
import { spawnSync } from "node:child_process";
import { linkSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASE_URL = process.env.BASE_URL ?? "https://citax-front.nicotrib699.workers.dev";
const AUDIT_VAULT = process.env.AUDIT_VAULT ?? "vault-citax-catalyst";
const FPS = 30;

// Desktop: viewport = output pixels and CSS zoom brings the layout back to 1280 CSS px, so every
// profile shows the same layout with text rasterized at full resolution. (Chrome's screencast
// ignores deviceScaleFactor and returns CSS-pixel frames.) The app's widest breakpoint is 1120 px,
// so zooming the desktop layout does not change it.
// Mobile: CSS zoom would make media queries see the full pixel width and switch to the desktop
// layout, so it uses a real DPR 3 phone viewport captured with screenshots instead.
const PROFILES = {
  "720p": { width: 1280, height: 720, zoom: 1 },
  "1080p": { width: 1920, height: 1080, zoom: 1.5 },
  "1440p": { width: 2560, height: 1440, zoom: 2 },
  "4k": { width: 3840, height: 2160, zoom: 3 },
  mobile: { width: 390, height: 844, dpr: 3, mobile: true },
};

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// Headless Chrome draws no pointer; a fake one makes clicks readable on video.
const CURSOR_JS = `(() => {
  if (document.getElementById("__demo_cursor")) return;
  const c = document.createElement("div");
  c.id = "__demo_cursor";
  c.style.cssText = "position:fixed;left:0;top:0;width:22px;height:22px;border-radius:50%;" +
    "background:rgba(0,87,255,.35);border:2px solid #0057FF;z-index:2147483647;pointer-events:none;" +
    "transform:translate(-50%,-50%);transition:left .6s ease,top .6s ease,scale .15s";
  document.body.appendChild(c);
})()`;

async function moveAndClick(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error(`not visible: ${locator}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.evaluate(CURSOR_JS);
  await page.evaluate(([x, y]) => {
    const c = document.getElementById("__demo_cursor");
    c.style.left = `${x}px`;
    c.style.top = `${y}px`;
  }, [x, y]);
  await pause(700);
  await page.evaluate(() => (document.getElementById("__demo_cursor").style.scale = "0.7"));
  await locator.click();
  await pause(150);
  await page.evaluate(() => {
    const c = document.getElementById("__demo_cursor");
    if (c) c.style.scale = "1";
  });
}

async function smoothScroll(page, { steps = 6, px = 260, delay = 450 } = {}) {
  for (let i = 0; i < steps; i++) {
    const moved = await page.evaluate((px) => {
      const before = window.scrollY;
      window.scrollBy({ top: px, behavior: "smooth" });
      return before + window.innerHeight < document.documentElement.scrollHeight - 2;
    }, px);
    await pause(delay);
    if (!moved) break;
  }
  await pause(600);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  await pause(900);
}

// First visible element among candidate names: desktop and mobile layouts label the same action differently.
async function firstVisible(page, names) {
  for (const name of names) {
    const all = page.getByRole("button", { name, exact: false });
    for (let i = 0; i < (await all.count()); i++) {
      if (await all.nth(i).isVisible()) return all.nth(i);
    }
  }
  throw new Error(`none visible: ${names.join(" | ")}`);
}

// Desktop lists vaults in the sidebar; the phone layout only has the "Cambiar de bóveda" select.
async function selectVault(page, name) {
  const chip = page.getByRole("button", { name });
  for (let i = 0; i < (await chip.count()); i++) {
    if (await chip.nth(i).isVisible()) return moveAndClick(page, chip.nth(i));
  }
  const select = page.getByLabel("Cambiar de bóveda");
  await moveAndClick(page, select.locator("xpath=.."));
  await select.selectOption({ label: name });
}

const nav = (page, label) => firstVisible(page, [label]).then((l) => moveAndClick(page, l));

const SCENES = [
  ["Inicio: tesorería 2-de-3 en Preprod", async (page) => {
    await pause(2500);
    await smoothScroll(page);
  }],
  ["AI Agent Card: prompt injection bloqueado por L1", async (page) => {
    await selectVault(page, "AI Agent Card — Smart Account");
    await pause(1500);
    await moveAndClick(page, await firstVisible(page, ["AI Agent Card Sandbox", "Agente IA"]));
    await pause(1500);
    const run = page.getByRole("button", { name: "Simular secuencia" });
    await moveAndClick(page, run);
    await page.getByRole("button", { name: "Simular secuencia" }).waitFor({ state: "visible", timeout: 60_000 });
    await page.waitForFunction(() =>
      [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Simular secuencia") && !b.disabled),
      null, { timeout: 60_000 });
    const sheet = page.getByRole("dialog", { name: "Simulador de Agente IA" });
    await sheet.evaluate((el) => el.querySelector(".sheet-card")?.scrollTo({ top: 99999, behavior: "smooth" }));
    await pause(3500);
    await moveAndClick(page, sheet.getByRole("button", { name: "Cerrar" }));
    await pause(800);
    await selectVault(page, "Citax Main Treasury (Preprod)");
    await pause(1000);
  }],
  ["Firmas: bandeja multisig 2-de-3", async (page) => {
    await nav(page, "Firmas");
    await pause(1500);
    await smoothScroll(page, { steps: 4 });
  }],
  ["Pagos: nómina batch, vesting y escrows", async (page) => {
    await nav(page, "Pagos");
    await pause(1500);
    await smoothScroll(page);
  }],
  ["Bóvedas: presets en un clic", async (page) => {
    await nav(page, "Bóvedas");
    await pause(1500);
    await smoothScroll(page);
  }],
  ["Auditoría pública sin wallet", async (page) => {
    await page.goto(`${BASE_URL}/audit/${AUDIT_VAULT}`, { waitUntil: "networkidle" });
    await pause(2500);
    await smoothScroll(page, { steps: 8 });
  }],
  ["Cierre", async (page) => {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await pause(3000);
  }],
];

function encode(framesDir, frames, endTs, outFile) {
  // Screencast frames only arrive when pixels change: resample to a constant FPS sequence by
  // hard-linking, for each output tick, the last frame captured at or before it.
  const seqDir = join(framesDir, "seq");
  mkdirSync(seqDir);
  const t0 = frames[0].ts;
  const total = Math.ceil((endTs - t0) * FPS);
  let j = 0;
  for (let k = 0; k < total; k++) {
    const t = t0 + k / FPS;
    while (j + 1 < frames.length && frames[j + 1].ts <= t) j++;
    linkSync(frames[j].file, join(seqDir, `${String(k).padStart(6, "0")}.jpg`));
  }
  const r = spawnSync("ffmpeg", [
    "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(seqDir, "%06d.jpg"),
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    outFile,
  ], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`ffmpeg failed for ${outFile}`);
}

async function record(name, profile) {
  const outDir = join(import.meta.dirname, "out");
  const framesDir = join(outDir, `frames-${name}`);
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });

  const zoom = profile.zoom ?? 1;
  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: profile.width, height: profile.height },
    deviceScaleFactor: profile.dpr ?? 1,
    isMobile: !!profile.mobile,
    hasTouch: !!profile.mobile,
  });
  if (zoom !== 1) await context.addInitScript((z) => (document.documentElement.style.zoom = String(z)), zoom);
  const page = await context.newPage();
  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500); // let the API cold start and fonts settle before the first frame

  const frames = [];
  const saveFrame = (buf) => {
    const file = join(framesDir, `${String(frames.length).padStart(6, "0")}.jpg`);
    writeFileSync(file, buf);
    frames.push({ file, ts: Date.now() / 1000 });
  };
  let stopCapture;
  if (profile.dpr > 1) {
    // Screenshots honour deviceScaleFactor; fast enough on a phone-sized viewport.
    let on = true;
    const loop = (async () => {
      while (on) {
        const buf = await page.screenshot({ type: "jpeg", quality: 95 }).catch(() => null); // fails mid-navigation
        if (buf) saveFrame(buf);
      }
    })();
    stopCapture = async () => { on = false; await loop; };
  } else {
    const cdp = await context.newCDPSession(page);
    cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
      saveFrame(Buffer.from(data, "base64"));
      cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, everyNthFrame: 1 });
    stopCapture = () => cdp.send("Page.stopScreencast");
  }

  const chapters = [];
  const t0 = Date.now();
  for (const [title, run] of SCENES) {
    chapters.push(`${new Date(Date.now() - t0).toISOString().slice(14, 19)} ${title}`);
    console.log(`  [${name}] ${title}`);
    await run(page);
  }
  const endTs = Date.now() / 1000;
  await stopCapture();
  await browser.close();
  if (frames.length < 2) throw new Error(`no frames captured for ${name}`);

  const outFile = join(outDir, `citax-demo-${name}.mp4`);
  encode(framesDir, frames, Math.max(endTs, frames.at(-1).ts + 1 / FPS), outFile);
  writeFileSync(join(outDir, `citax-demo-${name}.chapters.txt`), chapters.join("\n") + "\n");
  rmSync(framesDir, { recursive: true, force: true });
  console.log(`  -> ${outFile} (${frames.length} frames)`);
}

const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : ["1080p"];
for (const n of names) {
  if (!PROFILES[n]) {
    console.error(`unknown profile "${n}". Options: ${Object.keys(PROFILES).join(", ")}`);
    process.exit(1);
  }
}
for (const n of names) await record(n, PROFILES[n]);

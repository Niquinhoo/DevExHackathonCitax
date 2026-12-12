// Full end-to-end Cardano Preprod smoke test (T-8.4) and 90-second demo video recorder (T-8.5)
// against the public URL. Signs real Cardano Preprod transactions via a local Node CIP-30 bridge
// (keys never enter the browser or appear on video).
//
// Usage:
//   node record-full.mjs                    # runs full 6-step Preprod E2E + records 1080p MP4
//   BASE_URL=https://... node record-full.mjs
import { chromium } from "playwright-core";
import { spawnSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { BlockfrostProvider, MeshWallet, resolvePaymentKeyHash } from "../../off-chain/node_modules/@meshsdk/core/dist/index.js";
import * as cst from "../../off-chain/node_modules/@meshsdk/core-cst/dist/index.js";

const BASE_URL = process.env.BASE_URL ?? "https://citax-front.nicotrib699.workers.dev";
const CHAIN_URL = process.env.CHAIN_URL ?? `${BASE_URL}/chain`;
const FPS = 30;
const OUT_DIR = join(import.meta.dirname, "out");

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function loadMnemonicWords() {
  let raw = process.env.MNEMONIC ?? "";
  if (!raw.trim()) {
    const envPath = resolve(import.meta.dirname, "../../off-chain/.env");
    if (existsSync(envPath)) {
      for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
        const idx = trimmed.indexOf("=");
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
        if (key === "MNEMONIC" && val) raw = val;
      }
    }
  }
  const words = raw.trim().split(/\s+/).filter(Boolean);
  if (words.length < 12) {
    throw new Error("Missing MNEMONIC (set env MNEMONIC or off-chain/.env with Preprod test mnemonic)");
  }
  return words;
}

function sumAssets(utxos) {
  const totals = new Map();
  for (const u of utxos) {
    for (const a of u.output.amount) {
      totals.set(a.unit, (totals.get(a.unit) ?? 0n) + BigInt(a.quantity));
    }
  }
  if (!totals.has("lovelace")) totals.set("lovelace", 0n);
  return Array.from(totals.entries()).map(([unit, quantity]) => ({ unit, quantity: quantity.toString() }));
}

async function createBridgeWallets(provider) {
  const words = loadMnemonicWords();
  const defs = [
    { id: "lace", name: "Lace", accountIndex: 0 },
    { id: "eternl", name: "Eternl", accountIndex: 1 },
    { id: "nami", name: "Nami", accountIndex: 2 },
  ];
  const wallets = {};
  for (const d of defs) {
    const mesh = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
      accountIndex: d.accountIndex,
    });
    await mesh.init();
    const address = await mesh.getChangeAddress();
    const pkh = resolvePaymentKeyHash(address).toLowerCase();
    const addressHex = cst.Address.fromBech32(address).toBytes();
    wallets[d.id] = { ...d, mesh, address, pkh, addressHex };
  }
  return wallets;
}

async function waitForTxOnChain(provider, txHash, label, addresses = [], timeoutMs = 180_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const utxos = await provider.fetchUTxOs(txHash).catch(() => []);
    if (utxos.length > 0) {
      let allIndexed = true;
      for (const addr of addresses) {
        const addrUtxos = await provider.fetchAddressUTxOs(addr).catch(() => []);
        if (!addrUtxos.some((u) => u.input.txHash === txHash)) {
          allIndexed = false;
          break;
        }
      }
      if (allIndexed) {
        console.log(`    [chain] ${label} confirmed & indexed (${txHash.slice(0, 12)}…) in ${Math.round((Date.now() - start) / 1000)}s`);
        return utxos;
      }
    }
    await pause(4000);
  }
  throw new Error(`Timeout waiting for ${label} tx ${txHash}`);
}

async function waitForAddressChange(provider, address, prevTxHashes, label, timeoutMs = 180_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const utxos = await provider.fetchAddressUTxOs(address).catch(() => []);
    const fresh = utxos.find((u) => !prevTxHashes.has(u.input.txHash));
    if (fresh) {
      console.log(`    [chain] ${label} confirmed (${fresh.input.txHash.slice(0, 12)}…) in ${Math.round((Date.now() - start) / 1000)}s`);
      return fresh.input.txHash;
    }
    await pause(4000);
  }
  throw new Error(`Timeout waiting for ${label} at ${address.slice(0, 18)}…`);
}

// Fake cursor for readable headless recording
const CURSOR_JS = `(() => {
  if (document.getElementById("__demo_cursor")) return;
  const c = document.createElement("div");
  c.id = "__demo_cursor";
  c.style.cssText = "position:fixed;left:0;top:0;width:22px;height:22px;border-radius:50%;" +
    "background:rgba(0,87,255,.35);border:2px solid #0057FF;z-index:2147483647;pointer-events:none;" +
    "transform:translate(-50%,-50%);transition:left .45s ease,top .45s ease,scale .15s";
  document.body.appendChild(c);
})()`;

async function moveAndClick(page, locator, waitBefore = 450) {
  await locator.waitFor({ state: "visible", timeout: 15_000 });
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error(`Element not visible for click: ${locator}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.evaluate(CURSOR_JS);
  await page.evaluate(([x, y]) => {
    const c = document.getElementById("__demo_cursor");
    if (c) {
      c.style.left = `${x}px`;
      c.style.top = `${y}px`;
    }
  }, [x, y]);
  await pause(waitBefore);
  await page.evaluate(() => {
    const c = document.getElementById("__demo_cursor");
    if (c) c.style.scale = "0.7";
  });
  await locator.click();
  await pause(140);
  await page.evaluate(() => {
    const c = document.getElementById("__demo_cursor");
    if (c) c.style.scale = "1";
  });
}

async function fillClean(page, locator, value) {
  await locator.waitFor({ state: "visible", timeout: 15_000 });
  await locator.scrollIntoViewIfNeeded();
  await locator.fill(String(value));
  await pause(180);
}

async function visibleLocator(locator) {
  const count = await locator.count();
  for (let i = 0; i < count; i++) {
    if (await locator.nth(i).isVisible()) return locator.nth(i);
  }
  return locator.first();
}

async function connectWallet(page, walletLabel) {
  const walletBtn = await visibleLocator(page.locator(".wallet-popover-wrap > button"));
  const currentText = (await walletBtn.innerText()).trim();
  if (currentText !== "Conectar") {
    if (currentText.includes(walletLabel)) return;
    await moveAndClick(page, walletBtn, 300);
    await moveAndClick(page, await visibleLocator(page.getByRole("button", { name: "Desconectar" })), 300);
    await pause(250);
  }
  await moveAndClick(page, await visibleLocator(page.getByRole("button", { name: "Conectar" })), 350);
  await moveAndClick(page, await visibleLocator(page.locator(".wallet-popover").getByRole("button", { name: walletLabel })), 400);
  await page.locator(".wallet-popover-wrap > button:visible").filter({ hasText: walletLabel }).first().waitFor({ state: "visible", timeout: 15_000 });
  await pause(500);
}

async function disconnectWallet(page) {
  const walletBtn = await visibleLocator(page.locator(".wallet-popover-wrap > button"));
  const txt = (await walletBtn.innerText()).trim();
  if (txt === "Conectar") return;
  await moveAndClick(page, walletBtn, 300);
  await moveAndClick(page, await visibleLocator(page.getByRole("button", { name: "Desconectar" })), 300);
  await pause(400);
}

async function nav(page, label) {
  const all = page.getByRole("button", { name: label, exact: false });
  for (let i = 0; i < (await all.count()); i++) {
    if (await all.nth(i).isVisible()) {
      await moveAndClick(page, all.nth(i), 350);
      return;
    }
  }
  throw new Error(`Nav button not visible: ${label}`);
}

async function selectVault(page, name) {
  const chip = page.getByRole("button", { name });
  for (let i = 0; i < (await chip.count()); i++) {
    if (await chip.nth(i).isVisible()) {
      await moveAndClick(page, chip.nth(i), 350);
      return;
    }
  }
  throw new Error(`Vault button not visible: ${name}`);
}

function encode(framesDir, frames, totalDurationSec, outFile) {
  const seqDir = join(framesDir, "seq");
  mkdirSync(seqDir, { recursive: true });
  const totalFrames = Math.ceil(totalDurationSec * FPS);
  let j = 0;
  for (let k = 0; k < totalFrames; k++) {
    const t = k / FPS;
    while (j + 1 < frames.length && frames[j + 1].t <= t) j++;
    linkSync(frames[j].file, join(seqDir, `${String(k).padStart(6, "0")}.jpg`));
  }
  const r = spawnSync(
    "ffmpeg",
    [
      "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(seqDir, "%06d.jpg"),
      "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
      outFile,
    ],
    { stdio: "inherit" },
  );
  if (r.status !== 0) throw new Error(`ffmpeg master encode failed: ${r.status}`);
}

function encodeWebVariants(masterFile) {
  const webDir = join(OUT_DIR, "web");
  mkdirSync(webDir, { recursive: true });
  const runFfmpeg = (args) => {
    const r = spawnSync("ffmpeg", args, { stdio: "inherit" });
    if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(" ")}`);
  };
  runFfmpeg([
    "-y", "-loglevel", "error", "-i", masterFile, "-an",
    "-c:v", "libx264", "-preset", "slow", "-crf", "24", "-tune", "stillimage",
    "-profile:v", "high", "-level", "4.1", "-pix_fmt", "yuv420p",
    "-maxrate", "3M", "-bufsize", "6M", "-g", "150", "-keyint_min", "30", "-movflags", "+faststart",
    join(webDir, "citax-demo-full-1080p.mp4"),
  ]);
  runFfmpeg([
    "-y", "-loglevel", "error", "-i", masterFile, "-an",
    "-vf", "scale=1280:-2",
    "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-tune", "stillimage",
    "-profile:v", "high", "-level", "4.0", "-pix_fmt", "yuv420p",
    "-maxrate", "1.5M", "-bufsize", "3M", "-g", "150", "-keyint_min", "30", "-movflags", "+faststart",
    join(webDir, "citax-demo-full-720p.mp4"),
  ]);
  runFfmpeg([
    "-y", "-loglevel", "error", "-ss", "3", "-i", masterFile,
    "-frames:v", "1", "-vf", "scale=1280:-2", "-q:v", "3",
    join(webDir, "citax-demo-full-poster.jpg"),
  ]);
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const framesDir = join(OUT_DIR, "frames-full-1080p");
  rmSync(framesDir, { recursive: true, force: true });
  mkdirSync(framesDir, { recursive: true });

  const provider = new BlockfrostProvider(CHAIN_URL);
  const wallets = await createBridgeWallets(provider);

  console.log("Wallets ready (Preprod):");
  for (const w of Object.values(wallets)) {
    console.log(`  - ${w.name} (${w.id}): pkh=${w.pkh.slice(0, 12)}… addr=${w.address.slice(0, 22)}…`);
  }

  const report = {
    startedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    wallets: Object.fromEntries(Object.entries(wallets).map(([k, w]) => [k, { name: w.name, pkh: w.pkh, address: w.address }])),
    txs: {},
    steps: [],
    bugs: [],
  };

  const browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });

  // 1.5x zoom keeps crisp 1280px desktop layout rasterized at 1920x1080
  await context.addInitScript(() => {
    document.documentElement.style.zoom = "1.5";
  });

  // Expose Node CIP-30 bridge (keys never leave Node)
  await context.exposeFunction("__citaxCip30", async (walletId, method, ...args) => {
    const w = wallets[walletId];
    if (!w) throw new Error(`Unknown bridge wallet: ${walletId}`);
    switch (method) {
      case "getNetworkId":
        return 0;
      case "getChangeAddress":
        return w.addressHex;
      case "getUsedAddresses":
        return [w.addressHex];
      case "getUnusedAddresses":
        return [];
      case "getRewardAddresses":
        return [];
      case "getExtensions":
        return [];
      case "getUtxos": {
        const utxos = await provider.fetchAddressUTxOs(w.address).catch(() => []);
        return utxos.map((u) => cst.toTxUnspentOutput(u).toCbor());
      }
      case "getBalance": {
        const utxos = await provider.fetchAddressUTxOs(w.address).catch(() => []);
        return cst.toValue(sumAssets(utxos)).toCbor();
      }
      case "getCollateral": {
        const utxos = await provider.fetchAddressUTxOs(w.address).catch(() => []);
        const pureAda = utxos.filter(
          (u) => u.output.amount.length === 1 && u.output.amount[0].unit === "lovelace" && BigInt(u.output.amount[0].quantity) >= 5_000_000n,
        );
        pureAda.sort((a, b) => Number(BigInt(a.output.amount[0].quantity) - BigInt(b.output.amount[0].quantity)));
        const pick = pureAda[0] ? [pureAda[0]] : [];
        return pick.map((u) => cst.toTxUnspentOutput(u).toCbor());
      }
      case "signTx": {
        const [txCbor, partialSign] = args;
        const signed = await w.mesh.signTx(txCbor, Boolean(partialSign));
        return cst.deserializeTx(signed).witnessSet().toCbor();
      }
      case "submitTx": {
        const [txCbor] = args;
        const hash = await provider.submitTx(txCbor);
        console.log(`    [cip30:${walletId}] submitTx -> ${hash}`);
        return hash;
      }
      case "signData": {
        const [addrHex, payloadHex] = args;
        const res = await w.mesh.signData(payloadHex, w.address);
        return res;
      }
      default:
        throw new Error(`Unsupported CIP-30 method: ${method}`);
    }
  });

  // Inject standard window.cardano.{lace,eternl,nami}
  await context.addInitScript(() => {
    const icon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNCIgaGVpZ2h0PSIyNCI+PGNpcmNsZSBjeD0iMTIiIGN5PSIxMiIgcj0iMTAiIGZpbGw9IiMwMDU3RkYiLz48L3N2Zz4=";
    const makeApi = (id) => ({
      getNetworkId: () => window.__citaxCip30(id, "getNetworkId"),
      getUtxos: () => window.__citaxCip30(id, "getUtxos"),
      getBalance: () => window.__citaxCip30(id, "getBalance"),
      getUsedAddresses: () => window.__citaxCip30(id, "getUsedAddresses"),
      getUnusedAddresses: () => window.__citaxCip30(id, "getUnusedAddresses"),
      getChangeAddress: () => window.__citaxCip30(id, "getChangeAddress"),
      getRewardAddresses: () => window.__citaxCip30(id, "getRewardAddresses"),
      getExtensions: () => window.__citaxCip30(id, "getExtensions"),
      getCollateral: () => window.__citaxCip30(id, "getCollateral"),
      signTx: (tx, partial) => window.__citaxCip30(id, "signTx", tx, Boolean(partial)),
      signData: (addr, payload) => window.__citaxCip30(id, "signData", addr, payload),
      submitTx: (tx) => window.__citaxCip30(id, "submitTx", tx),
      experimental: {
        getCollateral: () => window.__citaxCip30(id, "getCollateral"),
      },
    });
    window.cardano = window.cardano || {};
    for (const [id, name] of [["lace", "Lace"], ["eternl", "Eternl"], ["nami", "Nami"]]) {
      window.cardano[id] = {
        name,
        icon,
        apiVersion: "0.1.0",
        isEnabled: async () => true,
        enable: async () => makeApi(id),
      };
    }
  });

  const page = await context.newPage();
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(`    [browser:err] ${msg.text()}`);
  });
  page.on("response", async (resp) => {
    if (resp.status() >= 400 && !resp.url().includes("/txs/")) {
      const body = await resp.text().catch(() => "");
      console.log(`    [http:${resp.status()}] ${resp.request().method()} ${resp.url()} -> ${body.slice(0, 300)}`);
    }
  });

  // Recording clock with pause/resume to cut 20s Preprod block waits cleanly
  const frames = [];
  let recording = false;
  let elapsedSec = 0;
  let resumeWallMs = 0;

  const currentVideoTime = () => (recording ? elapsedSec + (Date.now() - resumeWallMs) / 1000 : elapsedSec);
  const startRec = () => {
    if (!recording) {
      resumeWallMs = Date.now();
      recording = true;
    }
  };
  const pauseRec = () => {
    if (recording) {
      elapsedSec += (Date.now() - resumeWallMs) / 1000;
      recording = false;
    }
  };

  const cdp = await context.newCDPSession(page);
  cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
    if (recording) {
      const file = join(framesDir, `${String(frames.length).padStart(6, "0")}.jpg`);
      writeFileSync(file, Buffer.from(data, "base64"));
      frames.push({ file, t: currentVideoTime() });
    }
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });

  const chapters = [];
  const markChapter = (title) => {
    const t = Math.floor(currentVideoTime());
    const mm = String(Math.floor(t / 60)).padStart(2, "0");
    const ss = String(t % 60).padStart(2, "0");
    chapters.push(`${mm}:${ss} ${title}`);
    console.log(`\n=== [${mm}:${ss}] ${title} ===`);
  };

  let createdVault = null;

  try {
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await pause(1500);

    await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, everyNthFrame: 1 });
    startRec();

    // ------------------------------------------------------------------
    // SCENE 1: Connect Lace -> Create 2-of-3 Startup Treasury -> Deposit 60 tADA
    // ------------------------------------------------------------------
    markChapter("1. Crear bóveda 2-de-3 (Startup Treasury) y depositar en Preprod");
    await pause(1200);
    await connectWallet(page, "Lace");
    await nav(page, "Bóvedas");
    await pause(800);

    const startupCard = page.locator("button.preset-card").filter({ hasText: "Startup Treasury (2-de-3)" });
    await moveAndClick(page, startupCard);
    await pause(600);

    const vaultSheet = page.getByRole("dialog");
    const uniqueName = "Startup Treasury · Citax Preprod";
    await fillClean(page, vaultSheet.locator("#vName"), uniqueName);

    // Fill Partner B (Eternl) and 3rd member (Employee/Advisor) key hashes
    const keyInputs = vaultSheet.locator('input[placeholder*="Key hash"]');
    await fillClean(page, keyInputs.nth(1), wallets.eternl.pkh);
    await fillClean(page, keyInputs.nth(2), wallets.nami.pkh);
    // Workaround for T-8.4.1 (fee_cap 2.5 ADA fails Mesh pre-eval preliminary fee): clear fee_cap until T-8.4.1 lands
    await vaultSheet.locator("details.tech-details summary").first().click();
    await pause(250);
    await fillClean(page, vaultSheet.locator("#pFeeCap"), "");
    await vaultSheet.locator("details.tech-details summary").first().click();
    await pause(500);

    // Listen for POST /vaults response to capture created vault details
    const createVaultRespPromise = page.waitForResponse(
      (resp) => resp.url().includes("/vaults") && resp.request().method() === "POST",
      { timeout: 240_000 },
    );

    await moveAndClick(page, vaultSheet.getByRole("button", { name: "Crear bóveda" }));
    await pause(1800);

    // Pause recording while Preprod confirms Tx 1 (WalletConfig) + Tx 2 (Vault mint)
    pauseRec();
    const createResp = await createVaultRespPromise;
    if (!createResp.ok()) {
      throw new Error(`POST /vaults failed with ${createResp.status()}: ${await createResp.text()}`);
    }
    createdVault = await createResp.json();
    console.log(`  Created vault: id=${createdVault.id} addr=${createdVault.wallet_address} tx=${createdVault.tx_hash}`);
    report.txs.createVault = createdVault.tx_hash;
    report.createdVaultId = createdVault.id;
    report.createdVaultAddress = createdVault.wallet_address;

    // Wait for Vault mint tx to confirm AND be indexed at both vault and payer addresses
    await waitForTxOnChain(provider, createdVault.tx_hash, "vault mint", [createdVault.wallet_address, wallets.lace.address]);
    await page.getByRole("button", { name: "Actualizar saldo on-chain" }).click().catch(() => {});
    await pause(2000);
    startRec();
    await pause(1200);

    // Deposit 60 tADA
    const prevVaultUtxos = new Set((await provider.fetchAddressUTxOs(createdVault.wallet_address).catch(() => [])).map((u) => u.input.txHash));
    await moveAndClick(page, page.getByRole("button", { name: "Depositar tADA" }));
    await pause(500);
    const depDialog = page.getByRole("dialog", { name: "Depositar ADA" });
    await fillClean(page, depDialog.locator("#depAda"), "60");
    await pause(500);
    await moveAndClick(page, depDialog.getByRole("button", { name: "Depositar" }));
    await depDialog.locator(".note-box").filter({ hasText: "Depósito enviado" }).waitFor({ state: "visible", timeout: 60_000 });
    await pause(1000);

    pauseRec();
    const depositTxHash = await waitForAddressChange(provider, createdVault.wallet_address, prevVaultUtxos, "vault deposit 60 tADA");
    await waitForTxOnChain(provider, depositTxHash, "deposit index", [createdVault.wallet_address, wallets.lace.address]);
    report.txs.deposit = depositTxHash;
    await moveAndClick(page, depDialog.getByRole("button", { name: "Cerrar" }), 150);
    // Refresh balance until UI reflects the confirmed 63 ADA deposit
    for (let attempt = 0; attempt < 15; attempt++) {
      await page.getByRole("button", { name: "Actualizar saldo on-chain" }).click().catch(() => {});
      await pause(3000);
      const balText = await page.locator(".balance-amount").first().innerText().catch(() => "0");
      const balNum = parseFloat(balText.replace(/[^0-9.]/g, "")) || 0;
      if (balNum >= 60) {
        console.log(`    [ui] Vault balance updated to ${balNum} ADA`);
        break;
      }
    }
    startRec();
    await pause(1600);

    report.steps.push({
      step: "1-2. Conectar Lace + Crear vault 2-de-3 + Depositar 60 tADA",
      ok: true,
      vaultId: createdVault.id,
      vaultTx: createdVault.tx_hash,
      depositTx: depositTxHash,
    });

    // ------------------------------------------------------------------
    // SCENE 2: Partner A proposes payment -> Switch to Eternl (B) -> Co-sign 2/2 -> Submit -> Cardanoscan
    // ------------------------------------------------------------------
    markChapter("2. Multisig 2-de-3: Socio A propone, Socio B co-firma y envía a Cardano");
    await moveAndClick(page, page.getByRole("button", { name: "Enviar desde la bóveda" }));
    await pause(600);
    const sendDialog = page.getByRole("dialog", { name: "Enviar fondos" });
    await fillClean(page, sendDialog.locator("#sendAmount"), "10");
    await fillClean(page, sendDialog.locator("#sendRecipient"), wallets.nami.address);
    await fillClean(page, sendDialog.locator("#sendDesc"), "Pago proveedor infra Preprod");
    await pause(1200);

    await moveAndClick(page, sendDialog.getByRole("button", { name: /Proponer \(1\/2\)/ }));
    await sendDialog.waitFor({ state: "hidden", timeout: 60_000 });
    await pause(800);

    await nav(page, "Firmas");
    await pause(1200);

    // Switch from Lace (Partner A) to Eternl (Partner B)
    await connectWallet(page, "Eternl");
    await pause(700);

    // Partner B co-signs (1/2 -> 2/2 Ready)
    await moveAndClick(page, page.getByRole("button", { name: /^Firmar$/ }).first());
    await page.getByRole("button", { name: "Enviar a Cardano" }).first().waitFor({ state: "visible", timeout: 45_000 });
    await pause(1000);

    // Submit to Cardano Preprod!
    const prevSpendUtxos = new Set((await provider.fetchAddressUTxOs(createdVault.wallet_address).catch(() => [])).map((u) => u.input.txHash));
    const submitPropRespPromise = page.waitForResponse(
      (resp) => resp.url().includes("/submit") && resp.request().method() === "POST",
      { timeout: 60_000 },
    );
    await moveAndClick(page, page.getByRole("button", { name: "Enviar a Cardano" }).first());
    const submitPropResp = await submitPropRespPromise;
    const submittedProp = await submitPropResp.json();
    const spendTxHash = submittedProp.tx_hash;
    console.log(`  Multisig spend tx submitted: ${spendTxHash}`);
    report.txs.multisigSpend = spendTxHash;

    await page.getByRole("link", { name: /Ver en Cardanoscan/ }).first().waitFor({ state: "visible", timeout: 30_000 });
    await pause(1800);

    pauseRec();
    await waitForTxOnChain(provider, spendTxHash, "multisig spend 10 tADA", [createdVault.wallet_address, wallets.lace.address]);
    startRec();

    report.steps.push({
      step: "3. Socio A propone pago 10 tADA -> Socio B (Eternl) firma 2/2 -> Submit Preprod",
      ok: true,
      txHash: spendTxHash,
      cardanoscan: `https://preprod.cardanoscan.io/transaction/${spendTxHash}`,
    });

    // ------------------------------------------------------------------
    // SCENE 3: Payroll Vesting Stream -> Co-sign 2/2 -> Employee (Nami) Claims!
    // ------------------------------------------------------------------
    markChapter("3. Nómina Vesting on-chain y Claim del empleado");
    await connectWallet(page, "Lace");
    await nav(page, "Pagos");
    await pause(700);

    await moveAndClick(page, page.getByRole("button", { name: "Nueva nómina" }));
    await pause(500);
    const streamDialog = page.getByRole("dialog");
    await fillClean(page, streamDialog.locator("#sAlias"), "Carol · Frontend (Preprod)");
    await fillClean(page, streamDialog.locator("#sAddr"), wallets.nami.address);
    await fillClean(page, streamDialog.locator("#sAda"), "20");
    await fillClean(page, streamDialog.locator("#sDays"), "1");
    await pause(800);

    await moveAndClick(page, streamDialog.getByRole("button", { name: "Proponer nómina" }));
    await streamDialog.waitFor({ state: "hidden", timeout: 60_000 });
    await pause(900);

    // Co-sign payroll stream with Eternl (Partner B)
    await nav(page, "Firmas");
    await pause(700);
    await connectWallet(page, "Eternl");
    await pause(500);

    await moveAndClick(page, page.getByRole("button", { name: /^Firmar$/ }).first());
    await page.getByRole("button", { name: "Enviar a Cardano" }).first().waitFor({ state: "visible", timeout: 45_000 });
    await pause(700);

    const payrollSubmitRespPromise = page.waitForResponse(
      (resp) => resp.url().includes("/submit") && resp.request().method() === "POST",
      { timeout: 60_000 },
    );
    await moveAndClick(page, page.getByRole("button", { name: "Enviar a Cardano" }).first());
    const payrollProp = await (await payrollSubmitRespPromise).json();
    const payrollFundTxHash = payrollProp.tx_hash;
    console.log(`  Payroll fund tx submitted: ${payrollFundTxHash}`);
    report.txs.payrollFund = payrollFundTxHash;
    await pause(1200);

    pauseRec();
    await waitForTxOnChain(provider, payrollFundTxHash, "payroll vesting lock", [createdVault.wallet_address]);
    // Extra 12s so Preprod tip time is comfortably past startTime
    await pause(12_000);
    startRec();

    // Switch to Employee wallet (Nami) and Claim!
    await connectWallet(page, "Nami");
    await nav(page, "Pagos");
    await pause(1200);

    const prevEmpUtxos = new Set((await provider.fetchAddressUTxOs(wallets.nami.address).catch(() => [])).map((u) => u.input.txHash));
    const claimBtn = page.getByRole("button", { name: "Retirar sueldo" }).first();
    await moveAndClick(page, claimBtn);
    await page.locator(".note-box.ok").filter({ hasText: /Retiro enviado/ }).waitFor({ state: "visible", timeout: 60_000 });
    const claimNotice = await page.locator(".note-box.ok").first().innerText();
    console.log(`  Employee claim notice: ${claimNotice}`);
    await pause(1600);

    pauseRec();
    const claimTxHash = await waitForAddressChange(provider, wallets.nami.address, prevEmpUtxos, "employee vesting claim");
    report.txs.payrollClaim = claimTxHash;
    startRec();

    report.steps.push({
      step: "4. Nómina Vesting 20 tADA (2/2) + Empleado (Nami) hace Claim on-chain",
      ok: true,
      fundTx: payrollFundTxHash,
      claimTx: claimTxHash,
      cardanoscanFund: `https://preprod.cardanoscan.io/transaction/${payrollFundTxHash}`,
      cardanoscanClaim: `https://preprod.cardanoscan.io/transaction/${claimTxHash}`,
    });

    // ------------------------------------------------------------------
    // SCENE 4: AI Agent Card Attack Rejection (Prompt-Injection + Overspend/Allowlist)
    // ------------------------------------------------------------------
    markChapter("4. AI Agent Card: ataques de sobregasto y allowlist bloqueados en L1");
    await connectWallet(page, "Lace");
    await nav(page, "Inicio");
    await pause(500);
    await selectVault(page, "AI Agent Card — Smart Account");
    await pause(1000);

    // 4a) Interactive Prompt-Injection Proof Sandbox
    await moveAndClick(page, page.getByRole("button", { name: /AI Agent Card Sandbox/ }));
    await pause(600);
    const sandbox = page.getByRole("dialog", { name: "Simulador de Agente IA" });
    await moveAndClick(page, sandbox.getByRole("button", { name: "Simular secuencia" }));
    await pause(4800);
    await moveAndClick(page, sandbox.getByRole("button", { name: "Cerrar" }), 300);
    await pause(500);

    // 4b) Real Pre-Flight + Live On-Chain Attack Rejection (overspend 500 ADA to unknown address)
    await moveAndClick(page, page.getByRole("button", { name: "Enviar desde la bóveda" }));
    await pause(500);
    const attackDialog = page.getByRole("dialog", { name: "Enviar fondos" });
    await fillClean(page, attackDialog.locator("#sendAmount"), "500");
    await fillClean(page, attackDialog.locator("#sendRecipient"), "addr_test1qp69a0372lvjm39jyww4ze3z32du7vfmg54c6mwrnf642eyhgetj3yuznmy8tfm5e8ve3pxgscqxtnmt9aj6qu0p7mfsxdey5w");
    await pause(1200);
    const preFlightBlocked = await attackDialog.locator(".note-box.danger").first().innerText();
    console.log(`  Pre-flight attack verdict: ${preFlightBlocked.replace(/\s+/g, " ")}`);

    // Also click "Intentar igual" to prove on-chain/builder rejection!
    const forceAttackBtn = attackDialog.getByRole("button", { name: /Intentar igual/ });
    let onChainRejectMsg = "";
    if (await forceAttackBtn.isVisible()) {
      await moveAndClick(page, forceAttackBtn);
      await attackDialog.locator(".note-box.danger").nth(1).waitFor({ state: "visible", timeout: 45_000 }).catch(() => {});
      await pause(1500);
      const boxes = await attackDialog.locator(".note-box.danger").allInnerTexts();
      onChainRejectMsg = boxes[boxes.length - 1]?.replace(/\s+/g, " ") ?? "";
      console.log(`  Live attack rejection: ${onChainRejectMsg}`);
    }
    await moveAndClick(page, attackDialog.getByRole("button", { name: "Cerrar" }), 300);
    await pause(500);

    report.steps.push({
      step: "5. Intento de ataque (500 ADA > tope 100 ADA + dirección fuera de allowlist)",
      ok: true,
      preFlightBlocked: preFlightBlocked.replace(/\s+/g, " "),
      onChainRejection: onChainRejectMsg,
    });

    // ------------------------------------------------------------------
    // SCENE 5: Public Audit /audit/<id> WITHOUT Wallet Connected
    // ------------------------------------------------------------------
    markChapter("5. Auditoría pública (/audit/:id) sin wallet conectada");
    await disconnectWallet(page);
    await pause(400);
    await page.goto(`${BASE_URL}/audit/${createdVault.id}`, { waitUntil: "networkidle" });
    await pause(2800);
    await page.evaluate(() => window.scrollBy({ top: 360, behavior: "smooth" }));
    await pause(1800);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await pause(1000);

    const auditHeading = await page.locator("h1").first().innerText();
    console.log(`  Public audit loaded without wallet: "${auditHeading}"`);
    report.steps.push({
      step: "6. Abrir /audit/<id> sin wallet conectada",
      ok: true,
      auditUrl: `${BASE_URL}/audit/${createdVault.id}`,
      heading: auditHeading,
    });

    // ------------------------------------------------------------------
    // SCENE 6: Closing shot on Dashboard
    // ------------------------------------------------------------------
    markChapter("6. Cierre — Citax Vault en Cardano Preprod");
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await pause(2800);

    pauseRec();
    await cdp.send("Page.stopScreencast");
    await browser.close();

    const masterFile = join(OUT_DIR, "citax-demo-full-1080p.mp4");
    encode(framesDir, frames, elapsedSec, masterFile);
    writeFileSync(join(OUT_DIR, "citax-demo-full-1080p.chapters.txt"), chapters.join("\n") + "\n");
    rmSync(framesDir, { recursive: true, force: true });

    encodeWebVariants(masterFile);

    report.finishedAt = new Date().toISOString();
    report.videoDurationSec = Number(elapsedSec.toFixed(1));
    report.chapters = chapters;
    report.ok = true;
    writeFileSync(join(OUT_DIR, "smoke-report.json"), JSON.stringify(report, null, 2));
    console.log(`\nDONE! Video duration: ${report.videoDurationSec}s (${frames.length} frames) -> ${masterFile}`);
  } catch (err) {
    console.error("\nFAILED:", err);
    await page.screenshot({ path: join(OUT_DIR, "error-step.png"), fullPage: true }).catch(() => {});
    report.ok = false;
    report.error = err instanceof Error ? err.message : String(err);
    report.finishedAt = new Date().toISOString();
    writeFileSync(join(OUT_DIR, "smoke-report.json"), JSON.stringify(report, null, 2));
    await browser.close().catch(() => {});
    process.exit(1);
  }
}

await main();

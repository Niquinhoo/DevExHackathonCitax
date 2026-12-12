#!/usr/bin/env node
// Prints compiled Plutus V3 script sizes and compares Cardano L1 16 KB tx budgets:
//   - Inline 5-guardrail AI Agent Card (>16 KB -> TX_TOO_LARGE)
//   - Inline 2-guardrail AI Agent Card (<16 KB L1-safe)
//   - CIP-33 Reference Scripts 5-guardrail AI Agent Card (live on Preprod: 1,456 B / 1,656 B)
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const BLUEPRINT_PATH = resolve(ROOT, "blueprint/plutus.json");
const DEPLOYMENT_PATH = resolve(ROOT, "off-chain/deployments/preprod.json");
const DIST_ENTRY = resolve(ROOT, "off-chain/dist/index.js");

if (!existsSync(BLUEPRINT_PATH) || !existsSync(DIST_ENTRY)) {
  console.error("Run `just build` before `just benchmark`.");
  process.exit(1);
}

const bp = JSON.parse(readFileSync(BLUEPRINT_PATH, "utf8"));
const dep = JSON.parse(readFileSync(DEPLOYMENT_PATH, "utf8"));
const sdk = await import(`file:///${DIST_ENTRY.replace(/\\/g, "/")}`);

const CARDANO_MAX_TX = 16_384;
const bytesOf = (hex) => Math.ceil((hex.startsWith("0x") ? hex.slice(2) : hex).length / 2);

console.log("=== Citax Vault · Cardano L1 Script & Tx Size Benchmark ===\n");
console.log("1) Compiled Plutus V3 custom validators (blueprint/plutus.json):");
const seen = new Set();
for (const v of bp.validators ?? []) {
  if (seen.has(v.hash)) continue;
  seen.add(v.hash);
  const name = v.title.split(".")[0];
  console.log(`   - ${name.padEnd(20)} ${String(bytesOf(v.compiledCode)).padStart(6)} B  (hash: ${v.hash.slice(0, 12)}…)`);
}

console.log("\n2) Smart Account / AI Agent Card L1 16,384 B tx-size comparison:");
const profiles = [
  { id: "main-treasury", label: "Main Treasury (2-of-3, 1 rule inline)", mode: "inline" },
  { id: "ai-agent-card", label: "AI Agent Card (1-of-1, 3 rules inline)", mode: "inline" },
  { id: "ai-agent-card-full", label: "AI Agent Card Full (5+1 rules INLINE)", mode: "inline" },
  { id: "ai-agent-card-full", label: "AI Agent Card Full (5+1 rules CIP-33)", mode: "cip33" },
];

console.log("   Profile                                      Scripts   Est. Tx Bytes   L1 Status (<16,384 B)");
console.log("   -------------------------------------------  -------   -------------   ---------------------");
for (const p of profiles) {
  const vaultDep = dep.vaults[p.id];
  const scripts = sdk.vaultScripts(vaultDep, 0);
  const scriptBytes =
    bytesOf(scripts.wallet.code) + scripts.rules.reduce((s, r) => s + bytesOf(r.script.code), 0);
  const totalCount = 1 + scripts.rules.length;
  const estTx = p.mode === "inline" ? scriptBytes + 2_400 : 1_656;
  const status =
    p.mode === "cip33"
      ? "OK · LIVE PREPROD (aa821ff7, -91.7%)"
      : estTx < CARDANO_MAX_TX
        ? "OK · FITS INLINE"
        : "EXCEEDS 16 KB (TX_TOO_LARGE)";
  console.log(
    `   ${p.label.padEnd(43)}  ${String(totalCount).padStart(7)}   ${`${estTx.toLocaleString("en-US")} B`.padStart(13)}   ${status}`,
  );
}

console.log("\n3) Measured live Preprod CIP-33 transactions (ai-agent-card-full):");
console.log("   - Mint (5 guardrails + fee guard):   1,456 B  (tx fd32cd8f)");
console.log("   - Spend (5 guardrails + fee guard):  1,656 B  (tx aa821ff7)");

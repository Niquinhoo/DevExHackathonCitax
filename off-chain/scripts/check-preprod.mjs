#!/usr/bin/env node
// Offline 0-drift verifier: checks that the compiled blueprint/plutus.json and
// off-chain/dist/index.js derive the exact script hashes, addresses, and CIP-33
// reference-script hashes recorded in off-chain/deployments/preprod.json and README.md.
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const BLUEPRINT_PATH = resolve(ROOT, "blueprint/plutus.json");
const DEPLOYMENT_PATH = resolve(ROOT, "off-chain/deployments/preprod.json");
const README_PATH = resolve(ROOT, "README.md");
const DIST_ENTRY = resolve(ROOT, "off-chain/dist/index.js");

if (!existsSync(BLUEPRINT_PATH)) {
  console.error("ERROR: blueprint/plutus.json not found. Run `just build` first.");
  process.exit(1);
}
if (!existsSync(DIST_ENTRY)) {
  console.error("ERROR: off-chain/dist/index.js not found. Run `npm --prefix off-chain run build` first.");
  process.exit(1);
}

const bp = JSON.parse(readFileSync(BLUEPRINT_PATH, "utf8"));
const dep = JSON.parse(readFileSync(DEPLOYMENT_PATH, "utf8"));
const readme = readFileSync(README_PATH, "utf8");
const sdk = await import(`file:///${DIST_ENTRY.replace(/\\/g, "/")}`);

let failures = 0;
function check(label, ok, detail) {
  const mark = ok ? "OK  " : "FAIL";
  console.log(`[${mark}] ${label} — ${detail}`);
  if (!ok) failures++;
}

// 1. Verify blueprint contains both custom Plutus V3 validators
const titles = new Set((bp.validators ?? []).map((v) => v.title));
check(
  "blueprint.validators",
  titles.has("protocol_fee_guard.protocol_fee_guard.withdraw") &&
    titles.has("milestone_escrow.milestone_escrow.spend"),
  `${bp.validators?.length ?? 0} validators present`,
);

// 2. Verify ProtocolSettings derivation matches deployments/preprod.json & README.md
const protocolRef = sdk.settingsRefFor(dep.protocol, 0);
check(
  "ProtocolSettings",
  readme.includes(protocolRef.policyId) && readme.includes(protocolRef.address),
  `policy=${protocolRef.policyId.slice(0, 12)}… addr=${protocolRef.address.slice(0, 20)}…`,
);

// 3. Verify hardened milestone_escrow derivation matches README.md
const escrowHash = sdk.escrowScriptHash(protocolRef);
const escrowAddr = sdk.escrowAddress(protocolRef, 0);
check(
  "milestone_escrow (hardened)",
  readme.includes(escrowHash) && readme.includes(escrowAddr),
  `hash=${escrowHash.slice(0, 12)}… addr=${escrowAddr.slice(0, 20)}…`,
);

// 4. Verify every vault in deployments/preprod.json + CIP-33 refScripts 0-drift
for (const [name, vaultDep] of Object.entries(dep.vaults ?? {})) {
  const scripts = sdk.vaultScripts(vaultDep, 0);
  const feeGuard = scripts.rules.find((r) => r.kind === "feeGuard");
  const inReadme = readme.includes(scripts.address) && readme.includes(scripts.walletPolicy);
  check(
    `vault:${name}`,
    inReadme,
    `policy=${scripts.walletPolicy.slice(0, 12)}… feeGuard=${feeGuard?.hash.slice(0, 12) ?? "none"}… (${scripts.rules.length} rules)`,
  );

  if (vaultDep.refScripts) {
    const derivedHashes = [scripts.walletPolicy, ...scripts.rules.map((r) => r.hash)];
    const missing = derivedHashes.filter((h) => !vaultDep.refScripts[h]);
    check(
      `vault:${name}:cip33-refScripts`,
      missing.length === 0,
      missing.length === 0
        ? `all ${derivedHashes.length} CIP-33 script hashes match deployments/preprod.json`
        : `DRIFT: missing ${missing.length} hashes in preprod.json`,
    );
  }
}

if (failures > 0) {
  console.error(`\nPreprod drift check FAILED (${failures} mismatch(es)).`);
  process.exit(1);
}
console.log("\nAll Preprod script hashes, addresses & CIP-33 refScripts match blueprint (0 drift).");

// Citax Vault CLI: deploy and drive the protocol on a local devnet (INDEXER_URL
// in ../.env) or a public network (Demeter, DEMETER_API_KEY). One mnemonic
// (MNEMONIC in .env.local) pays and signs; it becomes the protocol admin on
// `protocol-init` and the vault admin + sole signer of a 1-of-N vault here.
// Multi-signer M-of-N spends are coordinated from the frontend / api-rust.
//
//   npx tsx src/cli.ts status
//   npx tsx src/cli.ts protocol-init [feeCollector] [feeBps]
//   npx tsx src/cli.ts pause | unpause
//   npx tsx src/cli.ts vault-create <name> <threshold> <member,...>
//   npx tsx src/cli.ts vault-deposit <name> <ada>
//   npx tsx src/cli.ts vault-pay <name> <address> <ada>
import type { BuiltTx } from "@meshsdk/core";

import { hasBundledBlueprint } from "./blueprint.js";
import {
  type CitaxEnv,
  createCitaxFromEnv,
  deploymentFile,
  loadDeployments,
  loadEnv,
  saveDeployments,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "./node.js";
import {
  launchProtocolSettings,
  networkIdOf,
  paymentKeyHash,
  ProtocolSettings,
  settingsRefFor,
} from "./protocol-settings.js";
import {
  buildAiAgentCardRules,
  buildPublishVaultRefScriptsTx,
  buildVaultSpendTx,
  createVault,
  createVaultSettings,
  depositToVault,
  fetchVault,
  prepareVaultDeployment,
  type RefScriptRefs,
} from "./vault.js";

const ada = (s: string) => BigInt(Math.round(Number(s) * 1e6));
const fmt = (lovelace: bigint) => `${Number(lovelace) / 1e6} ADA`;

function requireEnv(): CitaxEnv {
  if (!hasBundledBlueprint()) throw new Error("No blueprint bundled. Build on-chain first (just build).");
  const env = loadEnv();
  if (!env.ok) throw new Error(`Missing configuration: ${env.missing.join(", ")}. See .env.example.`);
  return env.env;
}

async function session() {
  const env = requireEnv();
  const input = await createCitaxFromEnv(env);
  const address = await input.wallet.getChangeAddress();
  const file = deploymentFile(env.network);
  const deployments = loadDeployments(file);
  /** Sign with the CLI wallet, submit, wait until the wallet sees it. */
  const send = async (built: BuiltTx, what: string) => {
    await built.sign();
    await built.submit();
    await waitForTx(input.provider, built.txHash, address);
    console.log(`${what}: ${built.txHash}`);
  };
  return { env, input, address, file, deployments, send };
}

async function protocol(s: Awaited<ReturnType<typeof session>>) {
  const dep = s.deployments.protocol;
  if (!dep) throw new Error("No ProtocolSettings yet: run protocol-init first.");
  return new ProtocolSettings({ ...s.input, deployment: dep });
}

async function status(): Promise<void> {
  if (!hasBundledBlueprint()) return console.log("No blueprint bundled: build on-chain first.");
  const env = loadEnv();
  if (!env.ok) return console.log(`Set: ${env.missing.join(", ")} (see .env.example)`);
  const s = await session();
  console.log(`Wallet ${s.address}`);
  if (!s.deployments.protocol) return console.log("No ProtocolSettings yet: run protocol-init.");
  const { current, pending } = await (await protocol(s)).read();
  console.log(
    `ProtocolSettings: paused=${current.paused} fee=${current.feeBps}bps min=${fmt(current.minFeeLovelace)} collector=${current.feeCollector}`,
  );
  if (pending) console.log(`  pending (after ${new Date(pending.applyAfter).toISOString()}):`, pending.value);
  for (const [name, dep] of Object.entries(s.deployments.vaults)) {
    const vault = await fetchVault(s.input, dep).catch((e: Error) => e);
    console.log(
      `Vault ${name}: ${vault instanceof Error ? vault.message : `${fmt(vault.lovelace)} at ${vault.scripts.address}`} (${dep.threshold}-of-${dep.members.length})`,
    );
  }
}

async function protocolInit(collector?: string, feeBps?: string): Promise<void> {
  const s = await session();
  if (await topupOnDevnet(s.input.provider, s.address, "10000")) console.log("Funded from the devnet faucet.");
  const { built, deployment } = await launchProtocolSettings({
    ...s.input,
    value: { feeCollector: collector ?? s.address, ...(feeBps ? { feeBps: Number(feeBps) } : {}) },
  });
  await s.send(built, "ProtocolSettings launched");
  saveDeployments({ protocol: deployment, vaults: {} }, s.file);
  console.log(`Saved to ${s.file} (vaults reset: they are bound to this instance).`);
}

async function setPaused(paused: boolean): Promise<void> {
  const s = await session();
  const settings = await protocol(s);
  const state = await settings.read();
  if (state.current.paused === paused && !state.pending) return console.log(`Already paused=${paused}.`);
  const { built, applyAfter } = await settings.propose({ paused });
  await s.send(built, `Proposed paused=${paused}`);
  await waitUntil(s.input.provider, applyAfter);
  await s.send(await settings.apply(), "Applied");
}

async function vaultCreate(name: string, threshold: string, members: string): Promise<void> {
  const s = await session();
  if (!s.deployments.protocol) throw new Error("Run protocol-init first.");
  // Members as payment key hashes or bech32 addresses.
  const keys = members.split(",").map((m) => (m.startsWith("addr") ? paymentKeyHash(m) : m));
  const cfg = { members: keys, threshold: Number(threshold) };
  const a = await createVaultSettings(s.input, cfg);
  await s.send(a.built, "WalletConfig launched");
  const protocolRef = settingsRefFor(s.deployments.protocol, networkIdOf(s.input.network));
  const b = await createVault({ ...s.input, protocol: protocolRef }, { config: a.config, ...cfg });
  await s.send(b.built, "Vault minted");
  s.deployments.vaults[name] = b.deployment;
  saveDeployments(s.deployments, s.file);
}

/**
 * AI Agent Card with all 5 guardrails (spec §5.2.1): 1-of-1 on this wallet's
 * key, scripts published as CIP-33 reference scripts, then minted. Vendors are
 * bech32 addresses; this wallet's address is added so its change is allowed.
 */
async function vaultCreateFull(name: string, vendors: string, maxPerTxAda = "25", periodBudgetAda = "100"): Promise<void> {
  const s = await session();
  if (!s.deployments.protocol) throw new Error("Run protocol-init first.");
  if (s.deployments.vaults[name]) throw new Error(`Vault "${name}" already exists`);
  const me = paymentKeyHash(s.address);
  const rules = buildAiAgentCardRules({
    maxPerTxLovelace: Number(ada(maxPerTxAda)),
    periodBudgetLovelace: Number(ada(periodBudgetAda)),
    allowedVendors: [...vendors.split(","), s.address],
    maxNetworkFeeLovelace: 5_000_000,
  });
  const a = await createVaultSettings(s.input, { members: [me], threshold: 1 });
  await s.send(a.built, "WalletConfig launched");
  const protocolRef = settingsRefFor(s.deployments.protocol, networkIdOf(s.input.network));
  const opts = { config: a.config, members: [me], threshold: 1, rules };
  const prepared = await prepareVaultDeployment({ ...s.input, protocol: protocolRef }, opts);
  let refs: RefScriptRefs = {};
  for (let remaining = 1; remaining > 0; ) {
    const pub = await buildPublishVaultRefScriptsTx(s.input, prepared, refs);
    await s.send(pub.built, `Reference scripts published (${pub.remaining} left)`);
    ({ refs, remaining } = pub);
  }
  const deployment = { ...prepared, refScripts: refs };
  const b = await createVault({ ...s.input, protocol: protocolRef }, { ...opts, deployment });
  await s.send(b.built, "Vault minted (5 guardrails via CIP-33)");
  s.deployments.vaults[name] = b.deployment;
  saveDeployments(s.deployments, s.file);
}

async function vault(s: Awaited<ReturnType<typeof session>>, name: string) {
  const dep = s.deployments.vaults[name];
  if (!dep) throw new Error(`No vault "${name}" in ${s.file}.`);
  return dep;
}

async function vaultDeposit(name: string, amount: string): Promise<void> {
  const s = await session();
  await s.send(await depositToVault(s.input, await vault(s, name), ada(amount)), "Deposited");
}

async function vaultPay(name: string, address: string, amount: string): Promise<void> {
  const s = await session();
  const deployment = await vault(s, name);
  const me = paymentKeyHash(s.address);
  const { built, fee } = await buildVaultSpendTx(
    { ...s.input, deployment },
    { address, lovelace: ada(amount) },
    // A devnet's time horizon is ~5 min: keep the validity window inside it.
    { signers: [me], ttlMs: s.env.provider.kind === "yaci" ? 120_000 : undefined },
  );
  await s.send(built, `Paid ${amount} ADA (protocol fee ${fmt(fee)})`);
}

const [command, ...args] = process.argv.slice(2);
const commands: Record<string, (...a: string[]) => Promise<void>> = {
  status,
  "protocol-init": protocolInit,
  pause: () => setPaused(true),
  unpause: () => setPaused(false),
  "vault-create": vaultCreate,
  "vault-create-full": vaultCreateFull,
  "vault-deposit": vaultDeposit,
  "vault-pay": vaultPay,
};
const run = commands[command ?? "status"];
if (!run) {
  console.error(`Unknown command "${command}". Commands: ${Object.keys(commands).join(", ")}`);
  process.exit(1);
}
run(...args).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});


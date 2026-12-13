/**
 * Bridge between the browser (CIP-30 wallet + chain provider from `.env`) and the
 * real transaction builders in `devexhackathoncitax-off-chain`.
 *
 * "Live" mode needs three things; when any is missing the screens fall back to
 * the demo flow instead of failing (AGENTS.md, golden rules 2–3):
 *   1. a chain provider (VITE_PROVIDER / VITE_PROVIDER_KEY),
 *   2. the global ProtocolSettings deployment (VITE_CITAX_PROTOCOL, the
 *      `protocol` entry of off-chain/deployments/<network>.json),
 *   3. a connected wallet on the configured network.
 * Each vault additionally needs its VaultDeployment, saved here when the vault
 * is created from this browser (or imported from the CLI's deployments file).
 */
import type { BuiltTx, UTxO } from "@meshsdk/core";
import { deserializeTx } from "@meshsdk/core-cst";
import {
  buildApproveEscrowTx,
  buildBatchFundPayrollFromVaultTx,
  buildClaimPayrollTx,
  buildFundEscrowFromVaultTx,
  buildFundPayrollFromVaultTx,
  buildRefundEscrowTx,
  buildVaultSpendTx,
  chainTime,
  createVault,
  createVaultSettings,
  decodeProtocolSettings,
  depositToVault,
  fetchVault,
  findSettingsUtxo,
  hasBundledBlueprint,
  networkIdOf,
  paymentKeyHash,
  ProtocolSettings,
  settingsRefFor,
  vaultScripts,
  type CitaxInput,
  type SettingsDeployment,
  type SettingsRef,
  type VaultDeployment,
  type VaultRules as ChainVaultRules,
} from "devexhackathoncitax-off-chain";
import type { VaultRules } from "./api";
import { config, missingConfig } from "../config";
import { wrapWalletWithLiveUtxos } from "./liveUtxos";
import { getChainProvider } from "./provider";
import type { ConnectedWalletSession } from "./wallet";
import { getLang, tr } from "./i18n";

export type LiveContext = CitaxInput & { protocol: SettingsRef; networkId: 0 | 1 };

function parseProtocol(raw: string | undefined): SettingsDeployment | null {
  if (!raw?.trim()) return null;
  try {
    const dep = JSON.parse(raw) as SettingsDeployment;
    if (!dep.seedUtxo?.txHash || typeof dep.seedUtxo.outputIndex !== "number" || !dep.authKeyHash) return null;
    return { ...dep, applyDelay: dep.applyDelay ?? 0 };
  } catch {
    return null;
  }
}

// Public verified Cardano Preprod deployment (mirrors off-chain/deployments/preprod.json).
// Enables instant live Preprod transactions when a reviewer supplies only a provider key.
const DEFAULT_PREPROD_PROTOCOL: SettingsDeployment = {
  seedUtxo: {
    txHash: "3926d35ffb11533abfbff1db8ce907cc66b1cd75a382dd0747bcc955e26ccfca",
    outputIndex: 0,
  },
  authKeyHash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
  applyDelay: 0,
};

const DEFAULT_PREPROD_PROTOCOL_REF: SettingsRef = {
  policyId: "bfeb52cc518323643f8cb1273d1b7acd5e05d462629ec1b511e4509f",
  tokenName: "73657474696e6773",
  address: "addr_test1wzl7k5kv2xpjxepl3jcjw0gm0tx4upw5vf3fasd4z8j9p8czvfvem",
};

const DEFAULT_PREPROD_VAULT_DEPLOYMENTS: Record<string, VaultDeployment> = {
  "vault-citax-catalyst": {
    config: {
      seedUtxo: {
        txHash: "9bcb3ef0a55710dd2908b645300d2a271675ed7cf429a02e8e23ef6df9333068",
        outputIndex: 1,
      },
      authKeyHash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      applyDelay: 0,
    },
    members: [
      "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      "c841bbef107df0196024250f27218b07d2065d936775e9535b56a60d",
      "932e8aa6dc11ddaec0501c9a8e30cb59a16a6fe71adba9367961d132",
    ],
    threshold: 2,
    walletSeed: {
      txHash: "9c6e877487873df5edd1078b261f564eafd5ae78f24732e5aef56e4f7f589a18",
      outputIndex: 1,
    },
    walletTokenName: "0722fc0c601447ea992e82b5d0dcf1fdebf71d8a710cfdaa075b375132692ac0",
    adminKeyHash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
    protocol: DEFAULT_PREPROD_PROTOCOL_REF,
    rules: {},
  },
  "vault-citax-ops-card": {
    config: {
      seedUtxo: {
        txHash: "9ca8f6c76c0fb706532926c9a92b962790e7f121a2254a681369e7523fbd98ae",
        outputIndex: 1,
      },
      authKeyHash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      applyDelay: 0,
    },
    members: ["ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d"],
    threshold: 1,
    walletSeed: {
      txHash: "972d3186e2de5bc6c048dcfefd384df73f94e40d40f250357fe34ef760d706db",
      outputIndex: 1,
    },
    walletTokenName: "ba1dc9bd4ac8645d0c95ab149a4e2f1fcbcf7c17d9ce54c0828d7e52bbb8871d",
    adminKeyHash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
    protocol: DEFAULT_PREPROD_PROTOCOL_REF,
    rules: {
      spendingLimit: 100_000_000,
      allowList: [
        "addr_test1qrw6ae9zu2nhkqvrmme9thxhzupxhmwlmdjxsskxeye4h8g4fpm02m75c6uezfd0lpmzak6zk9z6qfym57llkynhew5qsqymrz",
        "addr_test1qzsuevv3er2xayquzkgtvg3c9pwen6k3ajd3u0vw90dqdcv368s4yd5lth055c6lwuwfhlpn42zajklmmgf5ymsm87vq0f6525",
      ],
    },
  },
};

const protocolDeployment =
  parseProtocol(import.meta.env.VITE_CITAX_PROTOCOL) ??
  (config.network === "preprod" ? DEFAULT_PREPROD_PROTOCOL : null);

/** Why live transactions are unavailable, or null when they are. */
export function liveBlocker(session: ConnectedWalletSession | null): string | null {
  const lang = getLang();
  if (!hasBundledBlueprint()) {
    return tr(
      lang,
      "El paquete off-chain se compiló sin blueprint (corré `just build`).",
      "The off-chain package was built without a blueprint (run `just build`).",
    );
  }
  if (missingConfig().length > 0) {
    return tr(
      lang,
      `Falta ${missingConfig().join(", ")} en front-react-vite/.env.`,
      `Missing ${missingConfig().join(", ")} in front-react-vite/.env.`,
    );
  }
  if (!protocolDeployment) {
    return tr(
      lang,
      "Falta VITE_CITAX_PROTOCOL (el ProtocolSettings desplegado) en .env.",
      "Missing VITE_CITAX_PROTOCOL (the deployed ProtocolSettings) in .env.",
    );
  }
  if (!session) return tr(lang, "Conectá una wallet CIP-30 para firmar.", "Connect a CIP-30 wallet to sign.");
  return null;
}

/** Builder input for the connected wallet. Call only when `liveBlocker` is null. */
export function liveContext(session: ConnectedWalletSession): LiveContext {
  if (!protocolDeployment) throw new Error("VITE_CITAX_PROTOCOL no está configurado");
  const network = config.network;
  const networkId = networkIdOf(network);
  const provider = getChainProvider();
  const safeWallet = wrapWalletWithLiveUtxos(session.wallet, provider, session.changeAddress);
  return {
    provider,
    // BrowserWallet is a Mesh-format wallet, wrapped to strip stale CIP-30 UTxOs.
    wallet: safeWallet as unknown as CitaxInput["wallet"],
    network,
    networkId,
    protocol: settingsRefFor(protocolDeployment, networkId),
  };
}

// ---------------------------------------------------------------- Vault deployments
// shortcut: deployments live in this browser's localStorage; move them to api-rust
// once its Vault model can carry the deployment JSON.

const KEY = "citax.vault-deployments.v1";

type Stored = Record<string, VaultDeployment>;

function readAll(): Stored {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Stored;
  } catch {
    return {};
  }
}

export function getVaultDeployment(vaultId: string): VaultDeployment | null {
  const stored = readAll()[vaultId];
  if (stored) return stored;
  if (config.network === "preprod") {
    return DEFAULT_PREPROD_VAULT_DEPLOYMENTS[vaultId] ?? null;
  }
  return null;
}

export function saveVaultDeployment(vaultId: string, dep: VaultDeployment): void {
  localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [vaultId]: dep }));
}

// ---------------------------------------------------------------- Signing helpers

/** Sign with the connected wallet and submit; returns the tx hash. */
export async function signAndSubmit(built: BuiltTx): Promise<string> {
  await built.sign();
  await built.submit();
  return built.txHash;
}

/**
 * First signature of a multisig spend: the proposer signs what it can and the
 * partially signed CBOR goes to api-rust for the other members.
 */
export async function partialSign(built: BuiltTx): Promise<string> {
  await built.sign();
  return built.partialTx;
}

/** Wait until `txHash` is visible on chain (the next step spends its outputs). */
export async function waitForTx(ctx: LiveContext, txHash: string, timeoutMs = 180_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const utxos = await ctx.provider.fetchUTxOs(txHash).catch(() => [] as UTxO[]);
    if (utxos.length > 0) return;
    await new Promise((r) => setTimeout(r, 4_000));
  }
  throw new Error(`La transacción ${txHash.slice(0, 12)}… no se confirmó a tiempo`);
}

/** The UTxO at `txHash#index`, e.g. a payroll stream or an escrow. */
export async function fetchOutput(ctx: LiveContext, txHash: string, index: number): Promise<UTxO> {
  const [utxo] = await ctx.provider.fetchUTxOs(txHash, index);
  if (!utxo) {
    throw new Error(`No hay UTxO en ${txHash.slice(0, 12)}…#${index}: la transacción todavía no se envió/confirmó o ya se gastó.`);
  }
  return utxo;
}

/** Members' payment key hashes, proposer first, cut to the threshold. */
export function spendSigners(dep: VaultDeployment, proposerKeyHash: string): string[] {
  const others = dep.members.filter((m) => m !== proposerKeyHash);
  const ordered = dep.members.includes(proposerKeyHash) ? [proposerKeyHash, ...others] : others;
  return ordered.slice(0, dep.threshold);
}

export { paymentKeyHash };

/** True for a decodable Cardano transaction; false for the demo placeholders. */
export function isRealTx(cbor: string): boolean {
  try {
    deserializeTx(cbor);
    return true;
  } catch {
    return false;
  }
}

/** Payment key hashes a transaction requires (its `required_signers`). */
export function requiredSigners(cbor: string): string[] {
  return deserializeTx(cbor).body().requiredSigners()?.toCore() ?? [];
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// ---------------------------------------------------------------- Flows used by the screens

const KEY_HASH = /^[0-9a-f]{56}$/;

/** api-rust rule fields → the off-chain builder's rule shape. */
export function chainRules(rules: VaultRules): ChainVaultRules {
  const out: ChainVaultRules = {};
  if (rules.per_tx_limit_lovelace) out.spendingLimit = rules.per_tx_limit_lovelace;
  if (rules.period_limit_lovelace && rules.period_ms) {
    out.periodLimit = { interval: rules.period_ms, maxSpend: rules.period_limit_lovelace };
  }
  if (rules.cooldown_ms) out.window = rules.cooldown_ms;
  if (rules.allow_list?.length) out.allowList = rules.allow_list;
  if (rules.fee_cap_lovelace) out.feeCap = rules.fee_cap_lovelace;
  return out;
}

/**
 * Vault creation is two transactions (spec §5.2): the WalletConfig Settings
 * instance, then the Smart Wallet mint once the first is on chain.
 */
export async function liveCreateVault(
  session: ConnectedWalletSession,
  cfg: { members: string[]; threshold: number; rules: VaultRules },
  onStep: (msg: string) => void,
): Promise<{ deployment: VaultDeployment; address: string; walletPolicy: string; settingsPolicy: string; txHash: string }> {
  const bad = cfg.members.find((m) => !KEY_HASH.test(m));
  if (bad !== undefined) {
    throw new Error(
      bad ? `"${bad.slice(0, 12)}…" no es un key hash de pago (56 hex)` : "Completá el key hash o la dirección de cada firmante.",
    );
  }
  const ctx = liveContext(session);

  onStep("1/2 · Firmá la configuración de firmantes en tu wallet…");
  const step1 = await createVaultSettings(ctx, { members: cfg.members, threshold: cfg.threshold });
  const configTx = await signAndSubmit(step1.built);
  onStep("1/2 · Esperando que la configuración entre en un bloque…");
  await waitForTx(ctx, configTx);

  onStep("2/2 · Firmá la creación de la bóveda…");
  const step2 = await createVault(ctx, {
    config: step1.config,
    members: cfg.members,
    threshold: cfg.threshold,
    rules: chainRules(cfg.rules),
  });
  const txHash = await signAndSubmit(step2.built);
  const scripts = vaultScripts(step2.deployment, ctx.networkId);
  return {
    deployment: step2.deployment,
    address: scripts.address,
    walletPolicy: scripts.walletPolicy,
    settingsPolicy: scripts.configRef.policyId,
    txHash,
  };
}

export async function liveDeposit(session: ConnectedWalletSession, dep: VaultDeployment, lovelace: bigint): Promise<string> {
  return signAndSubmit(await depositToVault(liveContext(session), dep, lovelace));
}

/** A vault spend signed by the proposer, ready for the other members. */
export type LiveProposal = { txCbor: string; txHash: string; fee: bigint; complete: boolean };

/**
 * Builder input for a vault spend. The proposer pays the tx fee, so its change
 * output is a payout too: `full_recipient_allow_list` rejects it unless listed.
 */
function spendContext(session: ConnectedWalletSession, dep: VaultDeployment) {
  const allow = dep.rules.allowList;
  if (allow && !allow.includes(session.changeAddress)) {
    throw new Error(
      "La allowlist de esta bóveda no incluye la dirección de tu wallet: el cambio de la transacción saldría a una dirección no autorizada y full_recipient_allow_list la rechazaría. Proponé desde una wallet que esté en la allowlist.",
    );
  }
  return { ...liveContext(session), deployment: dep };
}

async function proposalFrom(result: Promise<{ built: BuiltTx; fee: bigint }>): Promise<LiveProposal> {
  const { built, fee } = await result;
  const txCbor = await partialSign(built);
  return { txCbor, txHash: built.txHash, fee, complete: built.missing.length === 0 };
}

export function liveSpend(
  session: ConnectedWalletSession,
  dep: VaultDeployment,
  payout: { address: string; lovelace: bigint },
): Promise<LiveProposal> {
  const ctx = spendContext(session, dep);
  return proposalFrom(buildVaultSpendTx(ctx, payout, { signers: spendSigners(dep, session.paymentKeyHash) }));
}

/** The vesting output is the spend's first output (payouts come first): index 0. */
export function liveFundPayroll(
  session: ConnectedWalletSession,
  dep: VaultDeployment,
  t: { beneficiaryAddress: string; lovelace: bigint; startTime: number; endTime: number; recoveryTime: number },
): Promise<LiveProposal> {
  const ctx = spendContext(session, dep);
  return proposalFrom(
    buildFundPayrollFromVaultTx(
      ctx,
      {
        beneficiary: { kind: "key", hash: paymentKeyHash(t.beneficiaryAddress) },
        amountLovelace: t.lovelace,
        startTime: t.startTime,
        endTime: t.endTime,
        recoveryTime: t.recoveryTime,
      },
      { signers: spendSigners(dep, session.paymentKeyHash) },
    ),
  );
}

/**
 * Atomic multi-recipient batch payroll (spec §5.5.b): funds N employee Vesting
 * streams in ONE transaction with ONE M-of-N signature round and ONE protocol fee.
 */
export function liveBatchFundPayroll(
  session: ConnectedWalletSession,
  dep: VaultDeployment,
  streams: Array<{
    beneficiaryAddress: string;
    lovelace: bigint;
    startTime: number;
    endTime: number;
    recoveryTime: number;
  }>,
): Promise<LiveProposal> {
  const ctx = spendContext(session, dep);
  return proposalFrom(
    buildBatchFundPayrollFromVaultTx(
      ctx,
      streams.map((t) => ({
        beneficiary: { kind: "key" as const, hash: paymentKeyHash(t.beneficiaryAddress) },
        amountLovelace: t.lovelace,
        startTime: t.startTime,
        endTime: t.endTime,
        recoveryTime: t.recoveryTime,
      })),
      { signers: spendSigners(dep, session.paymentKeyHash) },
    ),
  );
}

/** The escrow output is the spend's first output: index 0. */
export function liveFundEscrow(
  session: ConnectedWalletSession,
  dep: VaultDeployment,
  t: { payeeAddress: string; arbiterKeyHash: string; lovelace: bigint; deadline: number; milestoneHash: string },
): Promise<LiveProposal> {
  const ctx = spendContext(session, dep);
  return proposalFrom(
    buildFundEscrowFromVaultTx(
      ctx,
      {
        payee: t.payeeAddress,
        arbiter: { kind: "key", hash: t.arbiterKeyHash },
        amountLovelace: t.lovelace,
        deadline: t.deadline,
        milestoneHash: t.milestoneHash,
      },
      { signers: spendSigners(dep, session.paymentKeyHash) },
    ),
  );
}

export async function liveClaimPayroll(session: ConnectedWalletSession, txHash: string, index: number): Promise<string> {
  const ctx = liveContext(session);
  return signAndSubmit(await buildClaimPayrollTx(ctx, await fetchOutput(ctx, txHash, index)));
}

export async function liveSettleEscrow(
  session: ConnectedWalletSession,
  escrow: { tx_hash: string; output_index: number; payer: string },
  action: "approved" | "refunded",
): Promise<string> {
  const ctx = liveContext(session);
  const utxo = await fetchOutput(ctx, escrow.tx_hash, escrow.output_index);
  const built =
    action === "approved"
      ? await buildApproveEscrowTx(ctx, utxo, {
          approver: session.paymentKeyHash === escrow.payer ? "payer" : "arbiter",
        })
      : await buildRefundEscrowTx(ctx, utxo);
  return signAndSubmit(built);
}

// ---------------------------------------------------------------- Emergency pause

/** The key allowed to pause the protocol (the ProtocolSettings admin), if configured. */
export function protocolAdminKeyHash(): string | null {
  return protocolDeployment?.authKeyHash ?? null;
}

/** The on-chain `paused` flag of ProtocolSettings. */
export async function readProtocolPaused(): Promise<boolean> {
  if (!protocolDeployment) throw new Error("Falta VITE_CITAX_PROTOCOL (el ProtocolSettings desplegado) en .env.");
  const networkId = networkIdOf(config.network);
  const utxo = await findSettingsUtxo(getChainProvider(), settingsRefFor(protocolDeployment, networkId));
  if (!utxo?.output.plutusData) throw new Error("No se encontró el UTxO de ProtocolSettings on-chain.");
  const { state } = decodeProtocolSettings(utxo.output.plutusData, networkId);
  return state.current.paused;
}

/**
 * Pause or resume every vault spend (Settings `paused`). Settings changes take
 * two transactions: propose, then apply once the proposal window closed (~3 min).
 */
export async function liveSetProtocolPaused(
  session: ConnectedWalletSession,
  paused: boolean,
  onStep: (msg: string) => void,
): Promise<string> {
  if (!protocolDeployment) throw new Error("Falta VITE_CITAX_PROTOCOL (el ProtocolSettings desplegado) en .env.");
  if (session.paymentKeyHash !== protocolDeployment.authKeyHash) {
    throw new Error(`Solo el admin de ProtocolSettings (${protocolDeployment.authKeyHash.slice(0, 10)}…) puede pausar o reanudar.`);
  }
  const ctx = liveContext(session);
  const settings = new ProtocolSettings({ ...ctx, deployment: protocolDeployment });
  const state = await settings.read();
  // A matching proposal already on chain (e.g. the tab was closed while waiting): only apply it.
  let applyAfter = state.pending?.value.paused === paused ? state.pending.applyAfter : null;
  if (applyAfter === null) {
    if (state.current.paused === paused) {
      throw new Error(paused ? "El protocolo ya está pausado." : "El protocolo ya está activo.");
    }
    onStep("1/2 · Firmá la propuesta de cambio en tu wallet…");
    const proposal = await settings.propose({ paused });
    const proposeTx = await signAndSubmit(proposal.built);
    onStep("1/2 · Esperando que la propuesta entre en un bloque…");
    await waitForTx(ctx, proposeTx);
    applyAfter = proposal.applyAfter;
  }
  onStep("Esperando que cierre la ventana de la propuesta (~3 min)…");
  while ((await chainTime(ctx.provider)) < applyAfter) await new Promise((r) => setTimeout(r, 10_000));
  onStep("2/2 · Firmá la aplicación del cambio…");
  return signAndSubmit(await settings.apply());
}

/**
 * The vault's stateful rule counters from its datum: lovelace already spent in
 * the current `periodLimit` bucket and the end of the last spend's validity.
 */
export async function readVaultSpendState(
  dep: VaultDeployment,
): Promise<{ spentInPeriodLovelace: number; lastSpendUntilMs: number | null }> {
  const { state } = await fetchVault({ provider: getChainProvider(), network: config.network }, dep);
  const interval = dep.rules.periodLimit?.interval;
  // Same bucket key as advanceSpenderStates: the end of the current period.
  const periodEnd = interval ? (Math.floor(Date.now() / interval) + 1) * interval : 0;
  return {
    spentInPeriodLovelace: state.period && state.period.period === periodEnd ? state.period.accSpend : 0,
    lastSpendUntilMs: state.window?.lastUpper || null,
  };
}

/** One line for a sheet: whether its action builds a real transaction, and why not. */
export function liveMode(session: ConnectedWalletSession | null, vaultId: string): { live: boolean; text: string } {
  const blocker = liveBlocker(session);
  const lang = getLang();
  if (blocker) return { live: false, text: `${tr(lang, "Modo demo", "Demo mode")}: ${blocker}` };
  if (!getVaultDeployment(vaultId)) {
    return {
      live: false,
      text: tr(
        lang,
        "Modo demo: esta bóveda no se creó desde este navegador, no hay deployment on-chain.",
        "Demo mode: this vault was not created from this browser, so there is no on-chain deployment.",
      ),
    };
  }
  return {
    live: true,
    text: tr(
      lang,
      `Transacción real en ${config.network}, firmada con ${session!.name}.`,
      `Real transaction on ${config.network}, signed with ${session!.name}.`,
    ),
  };
}

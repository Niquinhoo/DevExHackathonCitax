import {
  applyParamsToScript,
  type Asset,
  type BuiltTx,
  type Data,
  deserializeDatum,
  certificate,
  guard,
  mConStr0,
  mint,
  type PartEntry,
  type PlutusScript,
  type PlutusScriptInput,
  referenceInput,
  resolveScriptHash,
  serializeNativeScript,
  output,
  spend,
  toMeshUtxo,
  TxBuilder,
  type UTxO,
  validity,
  withdrawal,
} from "@meshsdk/core";
import {
  credentialToData,
  type DelegatedScript,
  type WalletDatum,
  feeCapScript,
  fullRecipientAllowListScript,
  launchParts,
  lovelaceSpendingLimitScript,
  lovelaceSpendingPeriodLimitScript,
  nftNameFromRef,
  slotStart,
  smartWalletScript,
  smartWalletScriptAddress,
  spendingPeriodStateToData,
  spendingWindowScript,
  spendingWindowStateToData,
  walletConfigToData,
  walletDatumToData,
  walletDepositParts,
  walletMintRedeemer,
  walletSpendRedeemer,
} from "@contracts-library/meshjs";

import { findValidator, LANGUAGE_VERSION } from "./blueprint.js";
import { estimateRefScriptMinUtxo, MAX_PUBLISH_BATCH_SCRIPT_BYTES, scriptByteSize } from "./reference-scripts.js";
import { escrowLockParts, type EscrowTerms } from "./escrow.js";
import { lovelaceOf, payrollLockParts, type PayrollTerms } from "./payroll.js";
import {
  chainTime,
  type CitaxInput,
  computeFee,
  decodeProtocolSettings,
  findSettingsUtxo,
  networkIdOf,
  paymentKeyHash,
  type ProtocolSettingsValue,
  type SettingsDeployment,
  SETTINGS_UTXO_LOVELACE,
  type SettingsRef,
  settingsRefFor,
  settingsScriptFor,
} from "./protocol-settings.js";

// Citax vaults (spec/citax-vault.md §4.2, §4.4.1, §5.2–§5.5, §5.7): a
// contracts-library Smart Wallet whose M-of-N `WalletConfig` lives in its own
// Settings instance, guarded on every spend by optional built-in withdraw-0
// rules plus our `protocol_fee_guard`, which takes the protocol fee on the net
// lovelace outflow. Every spend here — a plain payout, an atomic payroll fund
// (vault → Vesting) or an atomic escrow fund (vault → milestone_escrow) — is
// one transaction built by `vaultSpendParts`. The vault pays its own protocol
// fee, so the fee is computed on payouts + fee (fixed point, `vaultFeeFor`).
//
// Multisig: builders return an UNSIGNED BuiltTx that requires every key in
// `signers`. Each signer calls `built.sign()` (partial by default) and passes
// `built.partialTx` on (api-rust coordinates); the last one submits.
//
// Browser-safe: no Node-only imports.

/** Default multisig coordination window (spec §5.4). */
export const DEFAULT_SPEND_TTL_MS = 30 * 60 * 1000;
/** Floor kept in the vault continuation (NFT + inline datum with up to 6 spenders needs ~2.05 ADA min-UTxO). */
export const MIN_VAULT_LOVELACE = 3_000_000n;

/** Optional built-in spending rules (Operating Smart Accounts, spec §6 #6). */
export type VaultRules = {
  /** Max net lovelace outflow per spend (strictly below). */
  spendingLimit?: number;
  /** Max cumulative outflow `maxSpend` per fixed `interval` ms bucket. */
  periodLimit?: { interval: number; maxSpend: number };
  /** At most one spend per `window` ms. */
  window?: number;
  /** Bech32 addresses allowed to receive payouts (incl. signers' change!). */
  allowList?: string[];
  /** Max transaction fee in lovelace. */
  feeCap?: number;
};

/** Everything needed to re-derive a vault. Persist it (no secrets inside). */
export type VaultDeployment = {
  /** The Settings instance holding `WalletConfig { members, threshold }`. */
  config: SettingsDeployment;
  members: string[];
  threshold: number;
  walletSeed: { txHash: string; outputIndex: number };
  walletTokenName: string;
  adminKeyHash: string;
  /** The global ProtocolSettings instance the fee guard reads. */
  protocol: SettingsRef;
  rules: VaultRules;
  /**
   * CIP-33 (spec §5.2.1): script hash → the UTxO holding that script as a
   * reference script. Scripts listed here are referenced instead of attached,
   * which is what lets all 5 rules + the fee guard fit in one tx.
   */
  refScripts?: RefScriptRefs;
};

export type OutRef = { txHash: string; outputIndex: number };
export type RefScriptRefs = Record<string, OutRef>;

/** Mutable spender state carried in the wallet datum. */
export type VaultState = {
  window?: { lastUpper: number };
  period?: { period: number; accSpend: number };
};

type Rule = { kind: keyof VaultRules | "feeGuard"; script: PlutusScript; hash: string };

export type VaultScripts = {
  wallet: PlutusScript;
  walletPolicy: string;
  address: string;
  feeGuard: PlutusScript;
  /** Every delegated spender, in datum order (fee guard last). */
  rules: Rule[];
  configRef: SettingsRef;
};

const withHash = (kind: Rule["kind"], script: PlutusScript): Rule => ({
  kind,
  script,
  hash: resolveScriptHash(script.code, script.version),
});

/** `protocol_fee_guard` pinned to one wallet and the ProtocolSettings NFT. */
export function feeGuardScript(walletPolicy: string, walletTokenName: string, protocol: SettingsRef): PlutusScript {
  const code = applyParamsToScript(
    findValidator("protocol_fee_guard.withdraw"),
    [credentialToData({ kind: "script", hash: walletPolicy }), walletTokenName, protocol.policyId, protocol.tokenName],
    "Mesh",
  );
  return { code, version: LANGUAGE_VERSION };
}

/** Derive every script of a vault. Pure. */
export function vaultScripts(dep: VaultDeployment, networkId: number): VaultScripts {
  const configRef = settingsRefFor(dep.config, networkId);
  const wallet = smartWalletScript({
    seedUtxo: dep.walletSeed,
    settingsPolicy: configRef.policyId,
    settingsTokenName: configRef.tokenName,
    walletTokenName: dep.walletTokenName,
    admin: { kind: "key", hash: dep.adminKeyHash },
  });
  const walletPolicy = resolveScriptHash(wallet.code, wallet.version);
  const base = { wallet: { kind: "script", hash: walletPolicy } as const, walletTokenName: dep.walletTokenName };
  const r = dep.rules;
  const rules: Rule[] = [];
  if (r.spendingLimit !== undefined)
    rules.push(withHash("spendingLimit", lovelaceSpendingLimitScript({ ...base, bound: r.spendingLimit })));
  if (r.periodLimit) rules.push(withHash("periodLimit", lovelaceSpendingPeriodLimitScript({ ...base, ...r.periodLimit })));
  if (r.window !== undefined) rules.push(withHash("window", spendingWindowScript({ ...base, window: r.window })));
  if (r.allowList) rules.push(withHash("allowList", fullRecipientAllowListScript({ ...base, allowed: r.allowList })));
  if (r.feeCap !== undefined) rules.push(withHash("feeCap", feeCapScript({ ...base, maxFee: r.feeCap })));
  const feeGuard = feeGuardScript(walletPolicy, dep.walletTokenName, dep.protocol);
  rules.push(withHash("feeGuard", feeGuard));
  return {
    wallet,
    walletPolicy,
    address: smartWalletScriptAddress(wallet, networkId),
    feeGuard,
    rules,
    configRef,
  };
}

/** The wallet datum for given states (stateless spenders carry `0`). */
export function walletDatumFor(scripts: VaultScripts, state: VaultState): WalletDatum {
  const spenders: DelegatedScript[] = scripts.rules.map(({ kind, hash }) => ({
    scriptHash: hash,
    data:
      kind === "window"
        ? spendingWindowStateToData(state.window ?? { lastUpper: 0 })
        : kind === "periodLimit"
          ? spendingPeriodStateToData(state.period ?? { period: 0, accSpend: 0 })
          : 0,
  }));
  return { spenders, depositors: [] };
}

/** `FeeTag { wallet, wallet_token_name }` (anti double satisfaction). */
export function feeTag(walletPolicy: string, walletTokenName: string): Data {
  return mConStr0([credentialToData({ kind: "script", hash: walletPolicy }), walletTokenName]);
}

/**
 * The fee a vault pays when it also pays the fee itself: the least `f` with
 * `f >= computeFee(payout + f)`, which is what the guard checks on the net
 * outflow.
 */
export function vaultFeeFor(payout: bigint, s: Pick<ProtocolSettingsValue, "feeBps" | "minFeeLovelace">): bigint {
  let fee = computeFee(payout, s);
  for (let next = computeFee(payout + fee, s); next > fee; next = computeFee(payout + fee, s)) fee = next;
  return fee;
}

/**
 * The spender states after a spend, mirroring the on-chain rules; throws with
 * the rule that would reject it. `validFrom`/`validUntil` must be slot starts
 * (the on-chain bounds), `netOutflow` the wallet's lovelace in − out.
 */
export function advanceSpenderStates(
  rules: VaultRules,
  state: VaultState,
  tx: { validFrom: number; validUntil: number; netOutflow: bigint },
): VaultState {
  const next: VaultState = {};
  if (rules.spendingLimit !== undefined && tx.netOutflow >= BigInt(rules.spendingLimit)) {
    throw new Error(`spending limit: outflow ${tx.netOutflow} must be < ${rules.spendingLimit}`);
  }
  if (rules.window !== undefined) {
    const last = state.window?.lastUpper ?? 0;
    if (last !== 0 && tx.validFrom - last < rules.window) {
      throw new Error(`spending window: next spend allowed from ${last + rules.window}`);
    }
    if (tx.validUntil - tx.validFrom > rules.window) {
      throw new Error("spending window: validity range wider than the window");
    }
    next.window = { lastUpper: tx.validUntil };
  }
  if (rules.periodLimit) {
    const { interval, maxSpend } = rules.periodLimit;
    const period = (Math.floor(tx.validFrom / interval) + 1) * interval;
    if (tx.validUntil > period) throw new Error("period limit: validity range crosses a period boundary");
    const cur = state.period ?? { period: 0, accSpend: 0 };
    if (period < cur.period) throw new Error("period limit: historical period");
    const out = Number(tx.netOutflow);
    const acc = cur.period === period ? cur.accSpend + out : out;
    if (acc > maxSpend) throw new Error(`period limit: ${acc} exceeds ${maxSpend} for this period`);
    next.period = { period, accSpend: acc };
  }
  return next;
}

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  map?: { k: PlutusJson; v: PlutusJson }[];
  int?: number | bigint;
  bytes?: string;
};

/** Decode the stateful spender states from a wallet UTxO's datum. */
export function decodeVaultState(scripts: VaultScripts, datumCbor: string): VaultState {
  const spenders = deserializeDatum<PlutusJson>(datumCbor).fields?.[0]?.map ?? [];
  const dataOf = (kind: Rule["kind"]) => {
    const hash = scripts.rules.find((r) => r.kind === kind)?.hash;
    return hash ? spenders.find((e) => e.k.bytes === hash)?.v : undefined;
  };
  const state: VaultState = {};
  const w = dataOf("window");
  if (w) state.window = { lastUpper: Number(w.fields?.[0]?.int ?? 0) };
  const p = dataOf("periodLimit");
  if (p) state.period = { period: Number(p.fields?.[0]?.int ?? 0), accSpend: Number(p.fields?.[1]?.int ?? 0) };
  return state;
}

// ------------------------------------------------------------ Create & read

/**
 * Step A (spec §5.2): launch the vault's `WalletConfig { members, threshold }`
 * in an untyped Settings instance owned by the wallet's key.
 */
export async function createVaultSettings(
  input: CitaxInput,
  cfg: { members: string[]; threshold: number },
): Promise<{ built: BuiltTx; config: SettingsDeployment }> {
  if (!Number.isInteger(cfg.threshold) || cfg.threshold < 1 || cfg.threshold > cfg.members.length) {
    throw new Error(`threshold must be in 1..${cfg.members.length}`);
  }
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const seed = utxos[0];
  if (!seed) throw new Error("No UTxOs found in wallet");
  const config: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash: paymentKeyHash(changeAddress),
    applyDelay: 0,
  };
  const parts = launchParts({
    script: settingsScriptFor(config),
    seedUtxo: toMeshUtxo(seed),
    datum: { current: walletConfigToData(cfg), next: null, nextApply: null },
    applyAuth: { kind: "key", hash: config.authKeyHash },
    networkId: networkIdOf(input.network),
    minUtxoLovelace: SETTINGS_UTXO_LOVELACE,
  });
  return { built: await builder.build(parts, { payer: input.wallet }), config };
}

/** How a script goes into a part: by reference when `refs` holds it (CIP-33), else attached. */
export function scriptSource(script: PlutusScript, refs?: RefScriptRefs): PlutusScriptInput {
  const scriptHash = resolveScriptHash(script.code, script.version);
  const reference = refs?.[scriptHash];
  return reference ? { reference, scriptHash, version: script.version } : script;
}

/**
 * Where reference scripts are parked: a native script `any []` address, which
 * nothing can ever spend, so no wallet's coin selection can eat a vault's
 * scripts. The lovelace under them is locked for good (spec §5.2.1).
 */
export function refScriptHolderAddress(networkId: number): string {
  return serializeNativeScript({ type: "any", scripts: [] }, undefined, networkId).address;
}

/**
 * Fix a vault's seed and rules before anything goes on chain (Step B input).
 * When an allow list is set, the current fee collector is added to it, or no
 * fee could ever be paid.
 */
export async function prepareVaultDeployment(
  input: CitaxInput & { protocol: SettingsRef },
  opts: { config: SettingsDeployment; members: string[]; threshold: number; rules?: VaultRules },
): Promise<VaultDeployment> {
  const networkId = networkIdOf(input.network);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const seed = utxos.find(
    (u) => u.txHash !== opts.config.seedUtxo.txHash || u.outputIndex !== opts.config.seedUtxo.outputIndex,
  );
  if (!seed) throw new Error("No UTxOs found in wallet");

  const rules: VaultRules = { ...opts.rules };
  if (rules.allowList) {
    const settingsUtxo = await findSettingsUtxo(input.provider, input.protocol);
    if (!settingsUtxo) throw new Error("ProtocolSettings UTxO not found");
    const { feeCollector } = decodeProtocolSettings(settingsUtxo.output.plutusData!, networkId).state.current;
    // shortcut: collector frozen at creation; if the admin moves it, swap the rule via UpdatePermissions.
    if (!rules.allowList.includes(feeCollector)) rules.allowList = [...rules.allowList, feeCollector];
  }

  const walletSeed = { txHash: seed.txHash, outputIndex: seed.outputIndex };
  return {
    config: opts.config,
    members: opts.members,
    threshold: opts.threshold,
    walletSeed,
    walletTokenName: nftNameFromRef(walletSeed),
    adminKeyHash: paymentKeyHash(changeAddress),
    protocol: input.protocol,
    rules,
  };
}

/**
 * CIP-33 Step B0 (spec §5.2.1): publish the next batch of this vault's scripts
 * (the Smart Wallet, every rule, the fee guard) as reference scripts. Each call
 * covers what fits in one tx (~12.5 KB of scripts) and never spends the vault's
 * seed; submit it, then call again with the returned `refs` until `remaining`
 * is 0. Then pass `{ ...deployment, refScripts: refs }` to `createVault`.
 */
export async function buildPublishVaultRefScriptsTx(
  input: CitaxInput,
  dep: VaultDeployment,
  published: RefScriptRefs = {},
): Promise<{ built: BuiltTx; refs: RefScriptRefs; remaining: number }> {
  const networkId = networkIdOf(input.network);
  const scripts = vaultScripts(dep, networkId);
  const pending = [scripts.wallet, ...scripts.rules.map((r) => r.script)]
    .map((script) => ({ script, hash: resolveScriptHash(script.code, script.version), bytes: scriptByteSize(script) }))
    .filter((e) => !published[e.hash]);
  if (pending.length === 0) throw new Error("Every vault script is already published");

  const batch: typeof pending = [];
  let bytes = 0;
  for (const e of pending) {
    if (batch.length > 0 && bytes + e.bytes > MAX_PUBLISH_BATCH_SCRIPT_BYTES) break;
    batch.push(e);
    bytes += e.bytes;
  }
  const holder = refScriptHolderAddress(networkId);
  const parts: PartEntry[] = batch.map((e) =>
    output({
      label: `ref:${e.hash}`,
      address: holder,
      value: { lovelace: estimateRefScriptMinUtxo(e.bytes) },
      scriptRef: e.script,
    }),
  );
  const seed = dep.walletSeed;
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const built = await builder.build(parts, {
    payer: input.wallet,
    canSelect: (u) => u.txHash !== seed.txHash || u.outputIndex !== seed.outputIndex,
  });
  const refs: RefScriptRefs = { ...published };
  for (const e of batch) {
    const out = built.outputs.find((o) => o.label === `ref:${e.hash}`);
    if (!out) throw new Error(`Reference output for ${e.hash} missing from the built tx`);
    refs[e.hash] = { txHash: built.txHash, outputIndex: out.outputIndex };
  }
  return { built, refs, remaining: pending.length - batch.length };
}

/**
 * Step B (spec §5.2): mint the Smart Wallet, registering every rule and the
 * fee guard. The wallet's key becomes the vault admin. Run after Step A is on
 * chain (it needs a fresh seed UTxO). Pass `deployment` (from
 * `prepareVaultDeployment`, with `refScripts` once published) to reference the
 * scripts instead of attaching them: the only way past 2 extra rules.
 */
export async function createVault(
  input: CitaxInput & { protocol: SettingsRef },
  opts: { config: SettingsDeployment; members: string[]; threshold: number; rules?: VaultRules; deployment?: VaultDeployment },
): Promise<{ built: BuiltTx; deployment: VaultDeployment }> {
  const deployment = opts.deployment ?? (await prepareVaultDeployment(input, opts));
  const refs = deployment.refScripts;
  if (!refs) assertInlineRulesBudget(deployment.rules);
  const networkId = networkIdOf(input.network);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos } = await builder.readPayer(input.wallet);
  const seed = utxos.find(
    (u) => u.txHash === deployment.walletSeed.txHash && u.outputIndex === deployment.walletSeed.outputIndex,
  );
  if (!seed) throw new Error("Vault seed UTxO is no longer in the wallet: prepare the deployment again");

  const scripts = vaultScripts(deployment, networkId);
  const initialDatum = walletDatumFor(scripts, {});
  // Same parts as contracts-library's walletMintParts, with each script by
  // reference when published. The wallet output carries MIN_VAULT_LOVELACE, not
  // the library's hardcoded 1.5 ADA: below min-UTxO with 6 spenders inline.
  const parts: PartEntry[] = [
    guard.pubKey({ keyHash: deployment.adminKeyHash }),
    scripts.rules.map((r) =>
      certificate.stakeRegistration({
        stake: { type: "SCRIPT", value: r.hash },
        witness: { plutus: scriptSource(r.script, refs), redeemer: { data: mConStr0([]) } },
      }),
    ),
    mint.plutus({
      script: scriptSource(scripts.wallet, refs),
      policyId: scripts.walletPolicy,
      redeemer: { data: (tx) => walletMintRedeemer(tx.output("wallet")) },
      assets: { [deployment.walletTokenName]: 1n },
    }),
    spend.pubKey({ utxo: toMeshUtxo(seed) }),
    output({
      label: "wallet",
      address: scripts.address,
      value: {
        lovelace: MIN_VAULT_LOVELACE,
        [scripts.walletPolicy + deployment.walletTokenName]: 1n,
      },
      datum: { type: "inline", data: walletDatumToData(initialDatum) },
    }),
  ];
  return { built: await builder.build(parts, { payer: input.wallet }), deployment };
}

export type VaultSnapshot = { utxo: UTxO; lovelace: bigint; state: VaultState; scripts: VaultScripts };

/** The vault's state UTxO (the one holding its NFT). */
export async function fetchVault(input: Pick<CitaxInput, "provider" | "network">, dep: VaultDeployment): Promise<VaultSnapshot> {
  const scripts = vaultScripts(dep, networkIdOf(input.network));
  const utxos = await input.provider.fetchAddressUTxOs(scripts.address, scripts.walletPolicy + dep.walletTokenName);
  const utxo = utxos.find((u) => u.output.plutusData);
  if (!utxo) throw new Error(`Vault UTxO not found at ${scripts.address}`);
  return { utxo, lovelace: lovelaceOf(utxo), state: decodeVaultState(scripts, utxo.output.plutusData!), scripts };
}

/** Deposit lovelace into the vault (spec §5.3). Returns the UNSIGNED tx. */
export async function depositToVault(input: CitaxInput, dep: VaultDeployment, lovelace: bigint): Promise<BuiltTx> {
  if (lovelace <= 0n) throw new Error("Deposit must be > 0");
  const vault = await fetchVault(input, dep);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const parts = walletDepositParts({
    script: vault.scripts.wallet,
    walletUtxo: vault.utxo,
    datum: walletDatumFor(vault.scripts, vault.state), // spenders unchanged on deposit
    deposit: [{ unit: "lovelace", quantity: lovelace.toString() }],
  });
  return builder.build(parts, { payer: input.wallet });
}

// ------------------------------------------------------------ Spend

export type VaultSpendOptions = {
  /** Member key hashes that will sign (at least `threshold`). */
  signers: string[];
  /** POSIX ms; default the chain's time. */
  now?: number;
  /**
   * Validity window length; default 30 min, clipped by the rules. Keep it
   * inside the network's time horizon (a Yaci devnet allows ~5 min).
   */
  ttlMs?: number;
};

export type VaultInput = CitaxInput & { deployment: VaultDeployment };

/**
 * Parts of one vault spend: `payouts` (parts that only add outputs) totalling
 * `payoutLovelace`, the tagged protocol fee, the advanced continuation, every
 * spender as withdraw-0, both Settings as reference inputs, and the signers.
 */
export async function vaultSpendParts(
  input: VaultInput,
  payouts: PartEntry[],
  payoutLovelace: bigint,
  opts: VaultSpendOptions,
): Promise<{ parts: PartEntry[]; fee: bigint; validFrom: number; validUntil: number }> {
  const dep = input.deployment;
  if (new Set(opts.signers).size < dep.threshold) throw new Error(`Need ${dep.threshold} distinct signers`);
  const stranger = opts.signers.find((s) => !dep.members.includes(s));
  if (stranger) throw new Error(`Signer ${stranger} is not a vault member`);

  const networkId = networkIdOf(input.network);
  const vault = await fetchVault(input, dep);
  const [configUtxo, protocolUtxo] = await Promise.all([
    findSettingsUtxo(input.provider, vault.scripts.configRef),
    findSettingsUtxo(input.provider, dep.protocol),
  ]);
  if (!configUtxo) throw new Error("Vault WalletConfig UTxO not found");
  if (!protocolUtxo) throw new Error("ProtocolSettings UTxO not found");
  const settings = decodeProtocolSettings(protocolUtxo.output.plutusData!, networkId).state.current;
  if (settings.paused) throw new Error("Protocol is paused: vault spends are disabled");

  const fee = vaultFeeFor(payoutLovelace, settings);
  const outflow = payoutLovelace + fee;
  const remaining = vault.lovelace - outflow;
  if (remaining < MIN_VAULT_LOVELACE) {
    throw new Error(`Vault holds ${vault.lovelace} lovelace; spend needs ${outflow} + ${MIN_VAULT_LOVELACE} floor`);
  }

  // Bounds at slot starts: the stateful rules store and compare them exactly.
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const validFrom = slotStart(builder, opts.now ?? (await chainTime(input.provider)));
  let until = validFrom + (opts.ttlMs ?? DEFAULT_SPEND_TTL_MS);
  if (dep.rules.window !== undefined) until = Math.min(until, validFrom + dep.rules.window);
  if (dep.rules.periodLimit) {
    const { interval } = dep.rules.periodLimit;
    until = Math.min(until, (Math.floor(validFrom / interval) + 1) * interval);
  }
  const validUntil = slotStart(builder, until);
  const state = advanceSpenderStates(dep.rules, vault.state, { validFrom, validUntil, netOutflow: outflow });

  const continuation: Asset[] = vault.utxo.output.amount.map((a) =>
    a.unit === "lovelace" ? { unit: a.unit, quantity: remaining.toString() } : a,
  );
  const parts: PartEntry[] = [
    opts.signers.map((keyHash) => guard.pubKey({ keyHash })),
    // withdraw-0 per rule, as contracts-library's invokeWithdrawalScript, by reference when published
    vault.scripts.rules.map((r) =>
      withdrawal.plutus({ script: scriptSource(r.script, dep.refScripts), redeemer: { data: mConStr0([]) }, amount: 0n }),
    ),
    validity({ from: validFrom, until: validUntil }),
    spend.plutus({
      utxo: vault.utxo,
      script: scriptSource(vault.scripts.wallet, dep.refScripts),
      redeemer: { data: walletSpendRedeemer() },
    }),
    referenceInput({ utxo: configUtxo }),
    referenceInput({ utxo: protocolUtxo }),
    ...payouts,
    fee > 0n &&
      output({
        address: settings.feeCollector,
        value: { lovelace: fee },
        datum: { type: "inline", data: feeTag(vault.scripts.walletPolicy, dep.walletTokenName) },
      }),
    output({
      label: "wallet",
      address: vault.utxo.output.address,
      value: continuation,
      datum: { type: "inline", data: walletDatumToData(walletDatumFor(vault.scripts, state)) },
    }),
  ];
  return { parts, fee, validFrom, validUntil };
}

async function buildSpend(input: VaultInput, payouts: PartEntry[], lovelace: bigint, opts: VaultSpendOptions) {
  const { parts, fee } = await vaultSpendParts(input, payouts, lovelace, opts);
  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  return { built: await builder.build(parts, { payer: input.wallet }), fee };
}

/** Direct payout from the vault (spec §5.4). */
export async function buildVaultSpendTx(
  input: VaultInput,
  payout: { address: string; lovelace: bigint },
  opts: VaultSpendOptions,
): Promise<{ built: BuiltTx; fee: bigint }> {
  if (payout.lovelace <= 0n) throw new Error("Payout must be > 0");
  return buildSpend(input, [output({ address: payout.address, value: { lovelace: payout.lovelace } })], payout.lovelace, opts);
}

/**
 * Atomic payroll fund (spec §5.5): the vault locks a Vesting stream in the same
 * transaction. The locker defaults to the vault admin's key.
 */
export async function buildFundPayrollFromVaultTx(
  input: VaultInput,
  terms: Omit<PayrollTerms, "locker"> & { locker?: PayrollTerms["locker"] },
  opts: VaultSpendOptions,
): Promise<{ built: BuiltTx; fee: bigint }> {
  const full = { ...terms, locker: terms.locker ?? { kind: "key" as const, hash: input.deployment.adminKeyHash } };
  return buildSpend(input, payrollLockParts(full, networkIdOf(input.network)), full.amountLovelace, opts);
}

/**
 * Atomic escrow fund (spec §5.7): the vault locks a milestone escrow in the
 * same transaction. The payer defaults to the vault admin's key.
 */
export async function buildFundEscrowFromVaultTx(
  input: VaultInput,
  terms: Omit<EscrowTerms, "payer"> & { payer?: EscrowTerms["payer"] },
  opts: VaultSpendOptions,
): Promise<{ built: BuiltTx; fee: bigint }> {
  const full = { ...terms, payer: terms.payer ?? { kind: "key" as const, hash: input.deployment.adminKeyHash } };
  return buildSpend(
    input,
    escrowLockParts(full, input.deployment.protocol, networkIdOf(input.network)),
    full.amountLovelace,
    opts,
  );
}

// ------------------------------------------------------------ Atomic Batch (spec §5.5.b)

/** Safe upper bound per batch tx to stay comfortably inside Cardano's 16 KB tx size limit. */
export const MAX_BATCH_RECIPIENTS = 25;

/** One item in an atomic multi-recipient batch spend (direct, Vesting payroll, or milestone escrow). */
export type BatchPayoutItem =
  | { kind: "direct"; address: string; lovelace: bigint }
  | { kind: "payroll"; terms: Omit<PayrollTerms, "locker"> & { locker?: PayrollTerms["locker"] } }
  | { kind: "escrow"; terms: Omit<EscrowTerms, "payer"> & { payer?: EscrowTerms["payer"] } };

/**
 * Pure helper: validate a batch of recipients and compile all payout outputs +
 * aggregate lovelace total before signing (spec §5.5.b).
 */
export function prepareBatchPayouts(
  items: readonly BatchPayoutItem[],
  opts: { adminKeyHash: string; protocol: SettingsRef; networkId: number },
): { parts: PartEntry[]; totalLovelace: bigint; recipientCount: number } {
  if (items.length === 0) throw new Error("Batch spend requires at least 1 recipient");
  if (items.length > MAX_BATCH_RECIPIENTS) {
    throw new Error(`Batch exceeds max ${MAX_BATCH_RECIPIENTS} recipients per transaction`);
  }

  const parts: PartEntry[] = [];
  let totalLovelace = 0n;

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    if (item.kind === "direct") {
      if (item.lovelace <= 0n) throw new Error(`Batch item #${i + 1}: direct payout must be > 0`);
      parts.push(output({ address: item.address, value: { lovelace: item.lovelace } }));
      totalLovelace += item.lovelace;
    } else if (item.kind === "payroll") {
      if (item.terms.amountLovelace <= 0n) throw new Error(`Batch item #${i + 1}: payroll amount must be > 0`);
      const full: PayrollTerms = {
        ...item.terms,
        locker: item.terms.locker ?? { kind: "key", hash: opts.adminKeyHash },
      };
      parts.push(...payrollLockParts(full, opts.networkId));
      totalLovelace += full.amountLovelace;
    } else {
      if (item.terms.amountLovelace <= 0n) throw new Error(`Batch item #${i + 1}: escrow amount must be > 0`);
      const full: EscrowTerms = {
        ...item.terms,
        payer: item.terms.payer ?? { kind: "key", hash: opts.adminKeyHash },
      };
      parts.push(...escrowLockParts(full, opts.protocol, opts.networkId));
      totalLovelace += full.amountLovelace;
    }
  }

  return { parts, totalLovelace, recipientCount: items.length };
}

/**
 * Atomic multi-recipient batch spend (spec §5.5.b): pays N recipients (direct,
 * Vesting payroll streams, and/or milestone escrows) from the vault in ONE
 * transaction, with ONE M-of-N signature round on the total amount and ONE
 * protocol fee output.
 */
export async function buildBatchVaultSpendTx(
  input: VaultInput,
  items: readonly BatchPayoutItem[],
  opts: VaultSpendOptions,
): Promise<{ built: BuiltTx; fee: bigint; totalPayoutLovelace: bigint; recipientCount: number }> {
  const { parts, totalLovelace, recipientCount } = prepareBatchPayouts(items, {
    adminKeyHash: input.deployment.adminKeyHash,
    protocol: input.deployment.protocol,
    networkId: networkIdOf(input.network),
  });
  const { built, fee } = await buildSpend(input, parts, totalLovelace, opts);
  return { built, fee, totalPayoutLovelace: totalLovelace, recipientCount };
}

/**
 * Atomic batch payroll (spec §5.5.b): funds N employee Linear Vesting streams
 * from the vault in ONE transaction and ONE M-of-N signature round.
 */
export async function buildBatchFundPayrollFromVaultTx(
  input: VaultInput,
  streams: ReadonlyArray<Omit<PayrollTerms, "locker"> & { locker?: PayrollTerms["locker"] }>,
  opts: VaultSpendOptions,
): Promise<{ built: BuiltTx; fee: bigint; totalPayoutLovelace: bigint; recipientCount: number }> {
  return buildBatchVaultSpendTx(
    input,
    streams.map((terms) => ({ kind: "payroll" as const, terms })),
    opts,
  );
}

// ------------------------------------------------------------ AI Agent Card Preset (spec §5.9)

export type AiAgentCardConfig = {
  /** Max lovelace an AI agent can spend in a single tx (strictly below). */
  maxPerTxLovelace: number;
  /** Rolling budget cap in lovelace per `periodMs`. */
  periodBudgetLovelace: number;
  /** Rolling period length in ms (default 24h). */
  periodMs?: number;
  /** Cooldown between agent spends in ms (anti-loop, default 60s). */
  cooldownMs?: number;
  /** Pre-approved vendor/API bech32 addresses the agent is allowed to pay. */
  allowedVendors: string[];
  /** Max network fee in lovelace (default 1_500_000 = 1.5 ADA). */
  maxNetworkFeeLovelace?: number;
};

/**
 * Cardano L1 max tx size is 16,384 bytes. Without CIP-33 reference scripts,
 * registering Smart Wallet + `protocol_fee_guard` + at most 2 extra withdraw-0
 * rules inline stays safely under the limit (~13.8 KB, verified on Preprod).
 */
export const MAX_INLINE_EXTRA_RULES = 2;

/** Count how many optional built-in withdraw-0 rules are enabled in `rules`. */
export function countExtraRules(rules: VaultRules): number {
  let n = 0;
  if (rules.spendingLimit !== undefined) n++;
  if (rules.periodLimit !== undefined) n++;
  if (rules.window !== undefined) n++;
  if (rules.allowList !== undefined) n++;
  if (rules.feeCap !== undefined) n++;
  return n;
}

/**
 * Guard against Cardano L1 `TX_TOO_LARGE` (>16,384 bytes) when registering
 * scripts inline (without CIP-33 reference scripts).
 */
export function assertInlineRulesBudget(rules: VaultRules): void {
  const count = countExtraRules(rules);
  if (count > MAX_INLINE_EXTRA_RULES) {
    throw new Error(
      `Inline vault registration supports at most ${MAX_INLINE_EXTRA_RULES} extra rules + protocol_fee_guard ` +
        `(got ${count}, which exceeds Cardano's 16,384-byte max tx size without CIP-33 reference scripts). ` +
        `Use buildInlineAiAgentCardRules() for the L1-safe profile.`,
    );
  }
}

export type InlineAiAgentCardConfig = {
  /** Max lovelace an AI agent can spend in a single tx (strictly below). */
  maxPerTxLovelace: number;
  /** Pre-approved vendor/API bech32 addresses the agent is allowed to pay. */
  allowedVendors: string[];
};

/**
 * L1-safe inline profile (`~13.8 KB < 16,384 B`, verified live on Preprod):
 * `lovelace_spending_limit` + `full_recipient_allow_list` + `protocol_fee_guard`.
 */
export function buildInlineAiAgentCardRules(cfg: InlineAiAgentCardConfig): VaultRules {
  if (cfg.maxPerTxLovelace <= 0) throw new Error("AI Agent maxPerTxLovelace must be > 0");
  if (cfg.allowedVendors.length === 0) {
    throw new Error("AI Agent card requires at least 1 allowed vendor address");
  }
  return {
    spendingLimit: cfg.maxPerTxLovelace,
    allowList: [...new Set(cfg.allowedVendors)],
  };
}

/**
 * Validate and build full 5-rule `VaultRules` for an Agentic Smart Account
 * (requires CIP-33 reference scripts on L1; for inline registration use
 * `buildInlineAiAgentCardRules`).
 */
export function buildAiAgentCardRules(cfg: AiAgentCardConfig): VaultRules {
  if (cfg.maxPerTxLovelace <= 0) throw new Error("AI Agent maxPerTxLovelace must be > 0");
  if (cfg.periodBudgetLovelace < cfg.maxPerTxLovelace) {
    throw new Error("AI Agent periodBudgetLovelace must be >= maxPerTxLovelace");
  }
  const periodMs = cfg.periodMs ?? 86_400_000;
  const cooldownMs = cfg.cooldownMs ?? 60_000;
  const feeCap = cfg.maxNetworkFeeLovelace ?? 1_500_000;
  if (periodMs <= 0) throw new Error("AI Agent periodMs must be > 0");
  if (cooldownMs <= 0) throw new Error("AI Agent cooldownMs must be > 0");
  if (feeCap <= 0) throw new Error("AI Agent maxNetworkFeeLovelace must be > 0");
  if (cfg.allowedVendors.length === 0) {
    throw new Error("AI Agent card requires at least 1 allowed vendor address");
  }
  return {
    spendingLimit: cfg.maxPerTxLovelace,
    periodLimit: { interval: periodMs, maxSpend: cfg.periodBudgetLovelace },
    window: cooldownMs,
    allowList: [...new Set(cfg.allowedVendors)],
    feeCap,
  };
}

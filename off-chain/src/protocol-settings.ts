import {
  type BuiltTx,
  type Data,
  deserializeAddress,
  deserializeDatum,
  type IFetcher,
  type ISubmitter,
  mConStr0,
  mConStr1,
  networkConfig,
  type NetworkInput,
  resolveScriptHash,
  serializeAddressObj,
  toMeshUtxo,
  TxBuilder,
  type TxWallet,
  type UTxO,
} from "@meshsdk/core";
import {
  addressToData,
  applyParts,
  launchParts,
  proposalTiming,
  proposeParts,
  SETTINGS_TOKEN_NAME,
  type SettingsDatum,
  type SettingsParams,
  settingsScript,
  settingsScriptAddress,
} from "@contracts-library/meshjs";

// Global Citax Vault `ProtocolSettings` (spec/citax-vault.md §4.1, §5.1), held
// in a contracts-library Settings UTxO. `protocol_fee_guard` and
// `milestone_escrow` read it as a reference input, authenticated by the
// settings NFT that their compile-time parameters pin.
//
// Browser-safe: no Node-only imports. Version note: @contracts-library/meshjs
// (package.json) and contracts-library-aiken (../on-chain/aiken.toml) ship the
// same Settings validator; bump them together.

/** Hard on-chain cap on `fee_bps` (5.00%), mirrored from `protocol_settings.ak`. */
export const MAX_FEE_BPS = 500;

/** MVP defaults: 0.50% with a 1.5 ADA floor (covers min-UTxO of a tagged output). */
export const DEFAULT_FEE_BPS = 50;
export const DEFAULT_MIN_FEE_LOVELACE = 1_500_000n;

/**
 * How long a propose transaction stays valid. It must outlast block production
 * (about 20 s on public networks) plus submission; apply waits for it to end.
 */
export const PROPOSE_TTL_MS = 180_000;

/**
 * Lovelace locked with a Settings UTxO. The library default (1.5 ADA) is short
 * for a ProtocolSettings datum, which carries an address and, while a proposal
 * is pending, the value twice.
 */
export const SETTINGS_UTXO_LOVELACE = 5_000_000n;

/**
 * Where the contracts read the chain and send transactions. Every Mesh
 * provider (BlockfrostProvider, YaciProvider, ...) is both. Give a MeshWallet
 * the same provider object: its UTxO reads are cached for 10 s, and a submit
 * clears that cache.
 */
export type CitaxProvider = IFetcher & ISubmitter;

/** What every transaction builder in this package needs. */
export type CitaxInput = {
  provider: CitaxProvider;
  /** Pays, receives change, and signs. */
  wallet: TxWallet;
  /** "preview", "preprod", "mainnet", or a devnet's `customNetwork(...)`. */
  network: NetworkInput;
};

/** Network id (0 test, 1 mainnet) of a builder network. */
export function networkIdOf(network: NetworkInput): 0 | 1 {
  return networkConfig(network).networkId === 1 ? 1 : 0;
}

/**
 * The chain's "now": the latest block's time (POSIX ms). Validity ranges built
 * from it never start ahead of the slot the node checks them against, as the
 * local clock can while the next block is pending.
 */
export async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

/** The payment key hash behind an address (throws for script addresses). */
export function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) throw new Error(`Address ${address} has no payment key`);
  return pubKeyHash;
}

/**
 * Everything needed to re-derive a Settings instance: its one-shot seed UTxO,
 * the key that may propose and apply changes, and the apply delay. Persist it;
 * the validators that read the instance are parameterised by its NFT.
 */
export type SettingsDeployment = {
  seedUtxo: { txHash: string; outputIndex: number };
  /** Payment key hash allowed to propose and apply changes. */
  authKeyHash: string;
  /** Minimum ms between a proposal's validity window and its apply. */
  applyDelay: number;
};

/** The settings NFT and the address of the UTxO holding it. */
export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

/** The contracts-library parameters of a deployment. */
export function settingsParams(deployment: SettingsDeployment): SettingsParams {
  const auth = { kind: "key", hash: deployment.authKeyHash } as const;
  return {
    seedUtxo: deployment.seedUtxo,
    proposeAuth: auth,
    applyAuth: auth,
    applyDelay: deployment.applyDelay,
    settingsTokenName: SETTINGS_TOKEN_NAME,
  };
}

/**
 * The parameterised UNTYPED settings script. Untyped because the same script
 * also holds each vault's `WalletConfig { members, threshold }` (spec §3.2).
 */
export function settingsScriptFor(deployment: SettingsDeployment) {
  return settingsScript(settingsParams(deployment));
}

export function settingsRefFor(
  deployment: SettingsDeployment,
  networkId: number,
): SettingsRef {
  const script = settingsScriptFor(deployment);
  return {
    policyId: resolveScriptHash(script.code, script.version),
    tokenName: SETTINGS_TOKEN_NAME,
    address: settingsScriptAddress(script, networkId),
  };
}

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  ref: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(ref.address, ref.policyId + ref.tokenName);
  return utxos.find((u) => u.output.plutusData !== undefined);
}

// ------------------------------------------------------------ Value & codec

/** Off-chain mirror of `ProtocolSettings` in `on-chain/lib/protocol_settings.ak`. */
export type ProtocolSettingsValue = {
  paused: boolean;
  /** Basis points, 0..MAX_FEE_BPS. */
  feeBps: number;
  minFeeLovelace: bigint;
  /** Bech32 address receiving protocol fees. */
  feeCollector: string;
};

/** Throws unless the value satisfies the on-chain bounds (spec §4.1). */
export function assertProtocolSettings(v: ProtocolSettingsValue): void {
  if (!Number.isInteger(v.feeBps) || v.feeBps < 0 || v.feeBps > MAX_FEE_BPS) {
    throw new Error(`fee_bps must be an integer in 0..${MAX_FEE_BPS}, got ${v.feeBps}`);
  }
  if (v.minFeeLovelace < 0n) throw new Error("min_fee_lovelace must be >= 0");
  addressToData(v.feeCollector); // throws on an undecodable address
}

const bool = (b: boolean): Data => (b ? mConStr1([]) : mConStr0([]));

/** `Constr 0 [pause_protocol, fee_bps, min_fee_lovelace, fee_collector]`. */
export function protocolSettingsToData(v: ProtocolSettingsValue): Data {
  return mConStr0([
    bool(v.paused),
    v.feeBps,
    v.minFeeLovelace,
    addressToData(v.feeCollector),
  ]);
}

type PlutusJson = {
  constructor?: number | bigint;
  fields?: PlutusJson[];
  int?: number | bigint;
  bytes?: string;
};

// Every JS object inherits `constructor`; check its type, not its presence.
function constrIndex(value: PlutusJson | undefined): number | null {
  const index = value?.constructor;
  return typeof index === "number" || typeof index === "bigint" ? Number(index) : null;
}

function decodeValue(value: PlutusJson | undefined, networkId: number): ProtocolSettingsValue {
  const [paused, feeBps, minFee, collector] = value?.fields ?? [];
  const flag = constrIndex(paused);
  if (
    constrIndex(value) !== 0 ||
    (flag !== 0 && flag !== 1) ||
    feeBps?.int === undefined ||
    minFee?.int === undefined ||
    collector === undefined
  ) {
    throw new Error("Settings value is not a ProtocolSettings record");
  }
  return {
    paused: flag === 1,
    feeBps: Number(feeBps.int),
    minFeeLovelace: BigInt(minFee.int),
    feeCollector: serializeAddressObj(collector as never, networkId),
  };
}

/** Plutus `Option`: `Constr 0 [x]` is Some(x), `Constr 1 []` is None. */
function decodeOption(value: PlutusJson | undefined): PlutusJson | null {
  return constrIndex(value) === 0 ? (value?.fields?.[0] ?? null) : null;
}

export type ProtocolSettingsState = {
  current: ProtocolSettingsValue;
  pending: { value: ProtocolSettingsValue; applyAfter: number } | null;
};

/** Decode the Settings UTxO's inline datum (CBOR hex). */
export function decodeProtocolSettings(
  datumCbor: string,
  networkId: number,
): { state: ProtocolSettingsState; datum: SettingsDatum } {
  const json = deserializeDatum<PlutusJson>(datumCbor);
  const [current, next, nextApply] = json.fields ?? [];
  const currentValue = decodeValue(current, networkId);
  const nextValue = decodeOption(next);
  const nextApplyValue = decodeOption(nextApply);
  const pending =
    nextValue && nextApplyValue?.int !== undefined
      ? { value: decodeValue(nextValue, networkId), applyAfter: Number(nextApplyValue.int) }
      : null;
  return {
    state: { current: currentValue, pending },
    datum: {
      current: protocolSettingsToData(currentValue),
      next: pending ? protocolSettingsToData(pending.value) : null,
      nextApply: pending ? pending.applyAfter : null,
    },
  };
}

/**
 * Protocol fee on a lovelace amount, mirroring `compute_fee` on-chain:
 * 0 when `fee_bps == 0` or `amount <= 0`, else `max(min_fee, amount*bps/10_000)`.
 */
export function computeFee(amount: bigint, s: Pick<ProtocolSettingsValue, "feeBps" | "minFeeLovelace">): bigint {
  if (s.feeBps === 0 || amount <= 0n) return 0n;
  const raw = (amount * BigInt(s.feeBps)) / 10_000n;
  return raw > s.minFeeLovelace ? raw : s.minFeeLovelace;
}

// ------------------------------------------------------------ Transactions

/**
 * Build the transaction that launches the global ProtocolSettings, owned by
 * the wallet's key: spends a wallet UTxO as the one-shot seed, mints the
 * settings NFT and locks the value. Returns the UNSIGNED transaction and the
 * deployment to persist once it is submitted.
 */
export async function launchProtocolSettings(
  input: CitaxInput & {
    value: Omit<ProtocolSettingsValue, "feeBps" | "minFeeLovelace" | "paused"> &
      Partial<ProtocolSettingsValue>;
    applyDelay?: number;
  },
): Promise<{ built: BuiltTx; deployment: SettingsDeployment }> {
  const value: ProtocolSettingsValue = {
    paused: false,
    feeBps: DEFAULT_FEE_BPS,
    minFeeLovelace: DEFAULT_MIN_FEE_LOVELACE,
    ...input.value,
  };
  assertProtocolSettings(value);

  const builder = new TxBuilder({ network: input.network, provider: input.provider });
  const { utxos, changeAddress } = await builder.readPayer(input.wallet);
  const seed = utxos[0];
  if (seed === undefined) throw new Error("No UTxOs found in wallet");

  const deployment: SettingsDeployment = {
    seedUtxo: { txHash: seed.txHash, outputIndex: seed.outputIndex },
    authKeyHash: paymentKeyHash(changeAddress),
    applyDelay: input.applyDelay ?? 0,
  };
  const parts = launchParts({
    script: settingsScriptFor(deployment),
    seedUtxo: toMeshUtxo(seed),
    datum: { current: protocolSettingsToData(value), next: null, nextApply: null },
    applyAuth: { kind: "key", hash: deployment.authKeyHash },
    networkId: networkIdOf(input.network),
    minUtxoLovelace: SETTINGS_UTXO_LOVELACE,
  });
  return { built: await builder.build(parts, { payer: input.wallet }), deployment };
}

/** A launched ProtocolSettings instance: read it, propose a change, apply it. */
export class ProtocolSettings {
  readonly ref: SettingsRef;
  private readonly builder: TxBuilder;
  private readonly networkId: 0 | 1;

  constructor(private readonly input: CitaxInput & { deployment: SettingsDeployment }) {
    this.networkId = networkIdOf(input.network);
    this.ref = settingsRefFor(input.deployment, this.networkId);
    this.builder = new TxBuilder({ network: input.network, provider: input.provider });
  }

  /** The Settings UTxO and its decoded datum. */
  async fetch(): Promise<{ utxo: UTxO; state: ProtocolSettingsState; datum: SettingsDatum }> {
    const utxo = await findSettingsUtxo(this.input.provider, this.ref);
    if (utxo === undefined) {
      throw new Error(`ProtocolSettings UTxO not found at ${this.ref.address}. Launch it first.`);
    }
    return { utxo, ...decodeProtocolSettings(utxo.output.plutusData!, this.networkId) };
  }

  async read(): Promise<ProtocolSettingsState> {
    return (await this.fetch()).state;
  }

  /**
   * Build the transaction proposing `patch` merged over the current value,
   * valid from `now` (default: the chain's). Returns the UNSIGNED transaction
   * and the earliest time (POSIX ms) it can be applied.
   */
  async propose(
    patch: Partial<ProtocolSettingsValue>,
    now?: number,
    ttlMs = PROPOSE_TTL_MS,
  ): Promise<{ built: BuiltTx; applyAfter: number }> {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, state, datum } = await this.fetch();
    const value = { ...state.current, ...patch };
    assertProtocolSettings(value);
    const timing = { validFrom, applyDelay: this.input.deployment.applyDelay, ttlMs };
    const parts = proposeParts({
      ...timing,
      script: settingsScriptFor(this.input.deployment),
      settingsUtxo: utxo,
      datum,
      newValue: protocolSettingsToData(value),
      proposeAuth: { kind: "key", hash: this.input.deployment.authKeyHash },
    });
    const built = await this.builder.build(parts, { payer: this.input.wallet });
    return { built, applyAfter: proposalTiming(timing).nextApply };
  }

  /** Build the transaction making the pending proposal current (UNSIGNED). */
  async apply(now?: number): Promise<BuiltTx> {
    const validFrom = now ?? (await chainTime(this.input.provider));
    const { utxo, datum } = await this.fetch();
    const parts = applyParts({
      script: settingsScriptFor(this.input.deployment),
      settingsUtxo: utxo,
      datum,
      validFrom,
      applyAuth: { kind: "key", hash: this.input.deployment.authKeyHash },
    });
    return this.builder.build(parts, { payer: this.input.wallet });
  }
}

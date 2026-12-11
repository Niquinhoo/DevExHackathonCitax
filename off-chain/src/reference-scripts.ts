import type { Data, MeshTxBuilder, PlutusScript } from "@meshsdk/core";
import type { VaultScripts } from "./vault.js";

/** Cardano L1 protocol parameter `maxTxSize` (Conway / Preprod / Mainnet). */
export const CARDANO_MAX_TX_BYTES = 16_384;

/** Conservative overhead for non-script body, datums, and witnesses in a vault spend tx. */
export const ESTIMATED_BASE_SPEND_TX_BYTES = 2_400;

/** Per-reference-input CBOR overhead when invoking a CIP-33 reference script (~42 B). */
export const CIP33_REF_INPUT_OVERHEAD_BYTES = 42;

/** Safe max script payload per CIP-33 publishing tx so publishing itself stays well under 16 KB. */
export const MAX_PUBLISH_BATCH_SCRIPT_BYTES = 12_500;

/** Cardano Conway `coinsPerUTxOByte` (4,310 lovelace/byte) with +10% safety buffer. */
const COINS_PER_UTXO_BYTE = 4_310n;
const BASE_UTXO_OVERHEAD_BYTES = 240n;
const MIN_REF_UTXO_LOVELACE = 2_000_000n;

export type PublishedRefScript = {
  kind: string;
  scriptHash: string;
  txHash: string;
  outputIndex: number;
  scriptBytes: number;
  minUtxoLovelace: bigint;
  version: "V3";
};

export type RefScriptPublishEntry = {
  kind: string;
  scriptHash: string;
  script: PlutusScript;
  scriptBytes: number;
  minUtxoLovelace: bigint;
};

export type RefScriptDeploymentPlan = {
  holderAddress: string;
  walletPolicy: string;
  entries: RefScriptPublishEntry[];
  /** Batches of scripts to publish so each publishing tx stays under `MAX_PUBLISH_BATCH_SCRIPT_BYTES`. */
  batches: RefScriptPublishEntry[][];
  inlineTotalScriptBytes: number;
  inlineEstimatedTxBytes: number;
  inlineFitsSingleTx: boolean;
  cip33RefOverheadBytes: number;
  cip33EstimatedTxBytes: number;
  cip33FitsSingleTx: boolean;
  savingsBytes: number;
  savingsPct: number;
  totalMinUtxoLovelace: bigint;
};

/** Exact compiled CBOR byte length of a hex-encoded PlutusScript. */
export function scriptByteSize(script: PlutusScript): number {
  const hex = script.code.startsWith("0x") ? script.code.slice(2) : script.code;
  return Math.ceil(hex.length / 2);
}

/**
 * Conservative min-UTxO lovelace estimate for locking a CIP-33 reference script
 * of `scriptBytes` bytes (using Cardano's `coinsPerUTxOByte = 4,310` + 10% buffer).
 */
export function estimateRefScriptMinUtxo(scriptBytes: number): bigint {
  if (scriptBytes <= 0) return MIN_REF_UTXO_LOVELACE;
  const raw = (BASE_UTXO_OVERHEAD_BYTES + BigInt(scriptBytes)) * COINS_PER_UTXO_BYTE;
  const buffered = (raw * 110n) / 100n;
  return buffered > MIN_REF_UTXO_LOVELACE ? buffered : MIN_REF_UTXO_LOVELACE;
}

/**
 * Analyses a `VaultScripts` bundle (e.g. a 5-guardrail AI Agent Card + `protocol_fee_guard`)
 * and builds an L1-safe CIP-33 reference-script publishing plan.
 */
export function planVaultRefScriptDeployment(
  scripts: VaultScripts,
  holderAddress: string,
): RefScriptDeploymentPlan {
  const allEntries: RefScriptPublishEntry[] = [
    {
      kind: "smart_wallet",
      scriptHash: scripts.walletPolicy,
      script: scripts.wallet,
      scriptBytes: scriptByteSize(scripts.wallet),
      minUtxoLovelace: estimateRefScriptMinUtxo(scriptByteSize(scripts.wallet)),
    },
    ...scripts.rules.map((r) => {
      const bytes = scriptByteSize(r.script);
      return {
        kind: r.kind,
        scriptHash: r.hash,
        script: r.script,
        scriptBytes: bytes,
        minUtxoLovelace: estimateRefScriptMinUtxo(bytes),
      };
    }),
  ];

  // Pack scripts into publishing batches that each stay comfortably under 16 KB.
  const batches: RefScriptPublishEntry[][] = [];
  let current: RefScriptPublishEntry[] = [];
  let currentBytes = 0;

  for (const entry of allEntries) {
    if (current.length > 0 && currentBytes + entry.scriptBytes > MAX_PUBLISH_BATCH_SCRIPT_BYTES) {
      batches.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(entry);
    currentBytes += entry.scriptBytes;
  }
  if (current.length > 0) batches.push(current);

  const inlineTotalScriptBytes = allEntries.reduce((sum, e) => sum + e.scriptBytes, 0);
  const inlineEstimatedTxBytes = ESTIMATED_BASE_SPEND_TX_BYTES + inlineTotalScriptBytes;
  const cip33RefOverheadBytes = allEntries.length * CIP33_REF_INPUT_OVERHEAD_BYTES;
  const cip33EstimatedTxBytes = ESTIMATED_BASE_SPEND_TX_BYTES + cip33RefOverheadBytes;
  const savingsBytes = Math.max(0, inlineTotalScriptBytes - cip33RefOverheadBytes);
  const savingsPct =
    inlineTotalScriptBytes > 0
      ? Number(((savingsBytes / inlineTotalScriptBytes) * 100).toFixed(1))
      : 0;
  const totalMinUtxoLovelace = allEntries.reduce((sum, e) => sum + e.minUtxoLovelace, 0n);

  return {
    holderAddress,
    walletPolicy: scripts.walletPolicy,
    entries: allEntries,
    batches,
    inlineTotalScriptBytes,
    inlineEstimatedTxBytes,
    inlineFitsSingleTx: inlineEstimatedTxBytes < CARDANO_MAX_TX_BYTES,
    cip33RefOverheadBytes,
    cip33EstimatedTxBytes,
    cip33FitsSingleTx: cip33EstimatedTxBytes < CARDANO_MAX_TX_BYTES,
    savingsBytes,
    savingsPct,
    totalMinUtxoLovelace,
  };
}

/**
 * Attaches CIP-33 reference-script outputs (`txOutReferenceScript`) to a `MeshTxBuilder`
 * so each script is permanently published on-chain and reusable by reference.
 */
export function attachPublishRefScriptsToBuilder(
  builder: Pick<MeshTxBuilder, "txOut" | "txOutReferenceScript">,
  holderAddress: string,
  entries: RefScriptPublishEntry[],
): void {
  for (const entry of entries) {
    builder
      .txOut(holderAddress, [
        { unit: "lovelace", quantity: entry.minUtxoLovelace.toString() },
      ])
      .txOutReferenceScript(entry.script.code, entry.script.version);
  }
}

/**
 * Invokes a `withdraw-0` guardrail script via CIP-33 reference input (`withdrawalTxInReference`)
 * instead of embedding the script bytes inline in the spend transaction.
 */
export function attachWithdrawZeroByReference(
  builder: Pick<
    MeshTxBuilder,
    | "withdrawalPlutusScriptV3"
    | "withdrawal"
    | "withdrawalTxInReference"
    | "withdrawalRedeemerValue"
  >,
  rewardAddress: string,
  ref: PublishedRefScript,
  redeemer: Data = { alternative: 0, fields: [] },
): void {
  builder
    .withdrawalPlutusScriptV3()
    .withdrawal(rewardAddress, "0")
    .withdrawalTxInReference(ref.txHash, ref.outputIndex, String(ref.scriptBytes), ref.scriptHash)
    .withdrawalRedeemerValue(redeemer);
}

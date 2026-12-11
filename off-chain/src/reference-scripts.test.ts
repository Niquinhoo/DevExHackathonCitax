import { describe, expect, it, vi } from "vitest";
import {
  CARDANO_MAX_TX_BYTES,
  MAX_PUBLISH_BATCH_SCRIPT_BYTES,
  attachPublishRefScriptsToBuilder,
  attachWithdrawZeroByReference,
  estimateRefScriptMinUtxo,
  planVaultRefScriptDeployment,
  type PublishedRefScript,
} from "./reference-scripts.js";
import { buildAiAgentCardRules, vaultScripts, type VaultDeployment } from "./vault.js";

const SAMPLE_KEY_HASH = "a".repeat(56);
const SAMPLE_TX_HASH = "b".repeat(64);
const SAMPLE_POLICY = "c".repeat(56);
const SAMPLE_HOLDER =
  "addr_test1qrw6ae9zu2nhkqvrmme9thxhzupxhmwlmdjxsskxeye4h8g4fpm02m75c6uezfd0lpmzak6zk9z6qfym57llkynhew5qsqymrz";

function makeFull5GuardrailDeployment(): VaultDeployment {
  return {
    config: {
      seedUtxo: { txHash: SAMPLE_TX_HASH, outputIndex: 0 },
      authKeyHash: SAMPLE_KEY_HASH,
      applyDelay: 0,
    },
    members: [SAMPLE_KEY_HASH],
    threshold: 1,
    walletSeed: { txHash: SAMPLE_TX_HASH, outputIndex: 1 },
    walletTokenName: "11".repeat(32),
    adminKeyHash: SAMPLE_KEY_HASH,
    protocol: {
      policyId: SAMPLE_POLICY,
      tokenName: "73657474696e6773",
      address: "addr_test1wzl7k5kv2xpjxepl3jcjw0gm0tx4upw5vf3fasd4z8j9p8czvfvem",
    },
    rules: buildAiAgentCardRules({
      maxPerTxLovelace: 100_000_000,
      periodBudgetLovelace: 500_000_000,
      periodMs: 86_400_000,
      cooldownMs: 300_000,
      allowedVendors: [SAMPLE_HOLDER],
      maxNetworkFeeLovelace: 5_000_000,
    }),
  };
}

describe("CIP-33 Reference Scripts helper (T-7.4)", () => {
  it("proves 5-guardrail AI Agent Card exceeds 16 KB inline but fits comfortably with CIP-33", () => {
    const scripts = vaultScripts(makeFull5GuardrailDeployment(), 0);
    const plan = planVaultRefScriptDeployment(scripts, SAMPLE_HOLDER);

    // 1 Smart Wallet + 5 built-in rules + 1 protocol_fee_guard = 7 scripts
    expect(plan.entries).toHaveLength(7);
    expect(plan.inlineEstimatedTxBytes).toBeGreaterThan(CARDANO_MAX_TX_BYTES);
    expect(plan.inlineFitsSingleTx).toBe(false);

    // With CIP-33 reference inputs, tx size drops well below 16,384 B (>95% script savings)
    expect(plan.cip33FitsSingleTx).toBe(true);
    expect(plan.cip33EstimatedTxBytes).toBeLessThan(CARDANO_MAX_TX_BYTES);
    expect(plan.savingsPct).toBeGreaterThan(95);

    // Publishing batches stay safely under MAX_PUBLISH_BATCH_SCRIPT_BYTES each
    expect(plan.batches.length).toBeGreaterThanOrEqual(2);
    for (const batch of plan.batches) {
      const batchBytes = batch.reduce((s, e) => s + e.scriptBytes, 0);
      expect(batchBytes).toBeLessThanOrEqual(MAX_PUBLISH_BATCH_SCRIPT_BYTES);
    }
    expect(plan.totalMinUtxoLovelace).toBeGreaterThan(14_000_000n);
  });

  it("computes conservative min-UTxO lovelace proportional to script size", () => {
    expect(estimateRefScriptMinUtxo(0)).toBe(2_000_000n);
    const small = estimateRefScriptMinUtxo(1_000);
    const large = estimateRefScriptMinUtxo(4_000);
    expect(large).toBeGreaterThan(small);
    expect(small).toBeGreaterThan(5_000_000n);
  });

  it("wires txOutReferenceScript and withdrawalTxInReference cleanly onto MeshTxBuilder", () => {
    const scripts = vaultScripts(makeFull5GuardrailDeployment(), 0);
    const plan = planVaultRefScriptDeployment(scripts, SAMPLE_HOLDER);

    const txOut = vi.fn().mockReturnThis();
    const txOutReferenceScript = vi.fn().mockReturnThis();
    attachPublishRefScriptsToBuilder(
      { txOut, txOutReferenceScript },
      SAMPLE_HOLDER,
      plan.batches[0],
    );
    expect(txOut).toHaveBeenCalledTimes(plan.batches[0].length);
    expect(txOutReferenceScript).toHaveBeenCalledTimes(plan.batches[0].length);

    const ref: PublishedRefScript = {
      kind: "feeGuard",
      scriptHash: plan.entries[plan.entries.length - 1].scriptHash,
      txHash: SAMPLE_TX_HASH,
      outputIndex: 0,
      scriptBytes: plan.entries[plan.entries.length - 1].scriptBytes,
      minUtxoLovelace: plan.entries[plan.entries.length - 1].minUtxoLovelace,
      version: "V3",
    };

    const builder = {
      withdrawalPlutusScriptV3: vi.fn().mockReturnThis(),
      withdrawal: vi.fn().mockReturnThis(),
      withdrawalTxInReference: vi.fn().mockReturnThis(),
      withdrawalRedeemerValue: vi.fn().mockReturnThis(),
    };
    attachWithdrawZeroByReference(builder, "stake_test1dummy", ref);
    expect(builder.withdrawalPlutusScriptV3).toHaveBeenCalledOnce();
    expect(builder.withdrawal).toHaveBeenCalledWith("stake_test1dummy", "0");
    expect(builder.withdrawalTxInReference).toHaveBeenCalledWith(
      SAMPLE_TX_HASH,
      0,
      String(ref.scriptBytes),
      ref.scriptHash,
    );
    expect(builder.withdrawalRedeemerValue).toHaveBeenCalledOnce();
  });
});

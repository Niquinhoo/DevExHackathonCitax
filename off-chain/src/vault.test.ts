import { serializeData } from "@meshsdk/core";
import { walletDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { settingsRefFor } from "./protocol-settings.js";
import {
  advanceSpenderStates,
  assertInlineRulesBudget,
  buildAiAgentCardRules,
  buildInlineAiAgentCardRules,
  countExtraRules,
  decodeVaultState,
  MAX_BATCH_RECIPIENTS,
  MAX_INLINE_EXTRA_RULES,
  prepareBatchPayouts,
  refScriptHolderAddress,
  scriptSource,
  type BatchPayoutItem,
  type VaultDeployment,
  vaultFeeFor,
  vaultScripts,
  walletDatumFor,
} from "./vault.js";

const FEES = { feeBps: 50, minFeeLovelace: 1_500_000n };
const seed = (i: number) => ({ txHash: "ab".repeat(32), outputIndex: i });
const DEP: VaultDeployment = {
  config: { seedUtxo: seed(0), authKeyHash: "01".repeat(28), applyDelay: 0 },
  members: ["01".repeat(28), "02".repeat(28), "03".repeat(28)],
  threshold: 2,
  walletSeed: seed(1),
  walletTokenName: "cafe",
  adminKeyHash: "01".repeat(28),
  protocol: settingsRefFor({ seedUtxo: seed(2), authKeyHash: "01".repeat(28), applyDelay: 0 }, 0),
  rules: { window: 3_600_000, periodLimit: { interval: 86_400_000, maxSpend: 50_000_000 } },
};

describe("vaultFeeFor", () => {
  it("covers the fee on payout + fee", () => {
    for (const payout of [1n, 100_000_000n, 1_000_000_000n, 123_456_789_012n]) {
      const fee = vaultFeeFor(payout, FEES);
      expect(fee).toBeGreaterThanOrEqual(1_500_000n);
      expect(fee * 10_000n).toBeGreaterThanOrEqual((payout + fee) * 50n - 9_999n);
      expect(fee - 1n < 1_500_000n || (fee - 1n) * 10_000n < (payout + fee - 1n) * 50n).toBe(true);
    }
    expect(vaultFeeFor(10n ** 12n, { feeBps: 0, minFeeLovelace: 1n })).toBe(0n);
  });
});

describe("advanceSpenderStates", () => {
  const H = 3_600_000;
  const t = 1_800_000_000_000;
  it("records the upper bound and accumulates within a period", () => {
    const s1 = advanceSpenderStates(DEP.rules, {}, { validFrom: t, validUntil: t + H, netOutflow: 10_000_000n });
    const period = (Math.floor(t / 86_400_000) + 1) * 86_400_000;
    expect(s1).toEqual({ window: { lastUpper: t + H }, period: { period, accSpend: 10_000_000 } });
    const s2 = advanceSpenderStates(DEP.rules, s1, { validFrom: t + 2 * H, validUntil: t + 3 * H, netOutflow: 5_000_000n });
    expect(s2.period?.accSpend).toBe(15_000_000);
  });

  it("rejects what the on-chain rules reject", () => {
    const s1 = advanceSpenderStates(DEP.rules, {}, { validFrom: t, validUntil: t + H, netOutflow: 1n });
    expect(() => advanceSpenderStates(DEP.rules, s1, { validFrom: t + H, validUntil: t + H + 1, netOutflow: 1n })).toThrow(/window/);
    expect(() => advanceSpenderStates(DEP.rules, {}, { validFrom: t, validUntil: t + 2 * H, netOutflow: 1n })).toThrow(/wider/);
    expect(() => advanceSpenderStates(DEP.rules, {}, { validFrom: t, validUntil: t + H, netOutflow: 60_000_000n })).toThrow(/period limit/);
    expect(() => advanceSpenderStates({ spendingLimit: 10 }, {}, { validFrom: t, validUntil: t + H, netOutflow: 10n })).toThrow(/limit/);
  });
});

describe.runIf(hasBundledBlueprint())("vault scripts", () => {
  it("derives the wallet, rules and a fee guard bound to this wallet", () => {
    const s = vaultScripts(DEP, 0);
    expect(s.walletPolicy).toMatch(/^[0-9a-f]{56}$/);
    expect(s.rules.map((r) => r.kind)).toEqual(["periodLimit", "window", "feeGuard"]);
    const other = vaultScripts({ ...DEP, walletSeed: seed(9) }, 0);
    expect(other.rules.at(-1)!.hash).not.toBe(s.rules.at(-1)!.hash);
  });

  it("references a script only when it is published (CIP-33)", () => {
    const { feeGuard, rules } = vaultScripts(DEP, 0);
    const hash = rules.at(-1)!.hash;
    expect(scriptSource(feeGuard)).toBe(feeGuard);
    expect(scriptSource(feeGuard, { ["00".repeat(28)]: seed(5) })).toBe(feeGuard);
    expect(scriptSource(feeGuard, { [hash]: seed(5) })).toEqual({ reference: seed(5), scriptHash: hash, version: "V3" });
  });

  it("round-trips spender states through the wallet datum", () => {
    const s = vaultScripts(DEP, 0);
    const state = { window: { lastUpper: 42 }, period: { period: 86_400_000, accSpend: 7 } };
    const cbor = serializeData(walletDatumToData(walletDatumFor(s, state)), "Mesh");
    expect(decodeVaultState(s, cbor)).toEqual(state);
  });
});

describe("refScriptHolderAddress", () => {
  it("is a script-credential address that differs per network", () => {
    expect(refScriptHolderAddress(0)).toMatch(/^addr_test1w/);
    expect(refScriptHolderAddress(1)).toMatch(/^addr1w/);
  });
});

describe("prepareBatchPayouts (atomic multi-recipient batch)", () => {
  const t0 = 1_800_000_000_000;
  const addr = "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3jcu5d8ps7zex2k2xt3uqxgjqnnj83ws8lhrn648jjxtwq2ytjqp";

  it("compiles a 10-employee batch into 10 outputs with exact aggregate total", () => {
    const items: BatchPayoutItem[] = Array.from({ length: 10 }, (_, i) => ({
      kind: "payroll" as const,
      terms: {
        beneficiary: { kind: "key" as const, hash: (i + 1).toString(16).padStart(56, "0") },
        amountLovelace: BigInt((i + 1) * 10_000_000),
        startTime: t0,
        endTime: t0 + 86_400_000,
        recoveryTime: t0 + 172_800_000,
      },
    }));
    const batch = prepareBatchPayouts(items, {
      adminKeyHash: DEP.adminKeyHash,
      protocol: DEP.protocol,
      networkId: 0,
    });
    expect(batch.recipientCount).toBe(10);
    expect(batch.parts).toHaveLength(10);
    // sum(1..10) * 10 ADA = 550 ADA = 550_000_000 lovelace
    expect(batch.totalLovelace).toBe(550_000_000n);
  });

  it("supports mixed direct + payroll items and rejects empty/oversized/non-positive batches", () => {
    const mixed: BatchPayoutItem[] = [
      { kind: "direct", address: addr, lovelace: 25_000_000n },
      {
        kind: "payroll",
        terms: {
          beneficiary: { kind: "key", hash: "aa".repeat(28) },
          amountLovelace: 75_000_000n,
          startTime: t0,
          endTime: t0 + 86_400_000,
          recoveryTime: t0 + 172_800_000,
        },
      },
    ];
    const batch = prepareBatchPayouts(mixed, {
      adminKeyHash: DEP.adminKeyHash,
      protocol: DEP.protocol,
      networkId: 0,
    });
    expect(batch.recipientCount).toBe(2);
    expect(batch.totalLovelace).toBe(100_000_000n);

    expect(() =>
      prepareBatchPayouts([], { adminKeyHash: DEP.adminKeyHash, protocol: DEP.protocol, networkId: 0 }),
    ).toThrow(/at least 1/);

    expect(() =>
      prepareBatchPayouts([{ kind: "direct", address: addr, lovelace: 0n }], {
        adminKeyHash: DEP.adminKeyHash,
        protocol: DEP.protocol,
        networkId: 0,
      }),
    ).toThrow(/> 0/);

    const tooMany: BatchPayoutItem[] = Array.from({ length: MAX_BATCH_RECIPIENTS + 1 }, () => ({
      kind: "direct" as const,
      address: addr,
      lovelace: 2_000_000n,
    }));
    expect(() =>
      prepareBatchPayouts(tooMany, { adminKeyHash: DEP.adminKeyHash, protocol: DEP.protocol, networkId: 0 }),
    ).toThrow(/exceeds max/);
  });
});

describe("buildAiAgentCardRules (Agentic Smart Account preset)", () => {
  const vendor = "addr_test1qz2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3jcu5d8ps7zex2k2xt3uqxgjqnnj83ws8lhrn648jjxtwq2ytjqp";

  it("builds a complete 5-rule guardrail set with deduplicated allowList", () => {
    const rules = buildAiAgentCardRules({
      maxPerTxLovelace: 20_000_000,
      periodBudgetLovelace: 100_000_000,
      allowedVendors: [vendor, vendor],
    });
    expect(rules).toEqual({
      spendingLimit: 20_000_000,
      periodLimit: { interval: 86_400_000, maxSpend: 100_000_000 },
      window: 60_000,
      allowList: [vendor],
      feeCap: 1_500_000,
    });
  });

  it("builds the L1-safe inline AI Agent profile (<= 2 extra rules + feeGuard < 16KB) and guards budget", () => {
    const inline = buildInlineAiAgentCardRules({
      maxPerTxLovelace: 25_000_000,
      allowedVendors: [vendor, vendor],
    });
    expect(inline).toEqual({
      spendingLimit: 25_000_000,
      allowList: [vendor],
    });
    expect(countExtraRules(inline)).toBe(MAX_INLINE_EXTRA_RULES);
    expect(() => assertInlineRulesBudget(inline)).not.toThrow();

    const full5 = buildAiAgentCardRules({
      maxPerTxLovelace: 20_000_000,
      periodBudgetLovelace: 100_000_000,
      allowedVendors: [vendor],
    });
    expect(countExtraRules(full5)).toBe(5);
    expect(() => assertInlineRulesBudget(full5)).toThrow(/16,384/);
  });

  it("rejects unsafe AI Agent card configurations", () => {
    expect(() =>
      buildAiAgentCardRules({ maxPerTxLovelace: 50_000_000, periodBudgetLovelace: 20_000_000, allowedVendors: [vendor] }),
    ).toThrow(/periodBudgetLovelace/);
    expect(() =>
      buildAiAgentCardRules({ maxPerTxLovelace: 20_000_000, periodBudgetLovelace: 100_000_000, allowedVendors: [] }),
    ).toThrow(/allowed vendor/);
  });
});

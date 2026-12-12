import type { UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";
import {
  buildDemoFixtures,
  computeProtocolFee,
  computeVestedPreview,
  DEFAULT_MIN_FEE_LOVELACE,
  estimateInlineScriptBudget,
  MAX_PROTOCOL_FEE_BPS,
  simulatePreFlight,
  VAULT_PRESETS,
} from "./citaxProtocol";
import { buildTreasuryAccountingCsv, detectAddressPoisoning } from "./exportCsv";
import { liveBlocker } from "./citax";
import { fetchLiveWalletUtxos, intersectLiveUtxos } from "./liveUtxos";
import { computeStakedTreasuryYield } from "./stakingYield";

function makeUtxo(txHash: string, outputIndex: number, address: string): UTxO {
  return {
    input: { txHash, outputIndex },
    output: {
      address,
      amount: [{ unit: "lovelace", quantity: "10000000" }],
    },
  };
}

describe("citaxProtocol — fee & L1 budget math", () => {
  it("enforces the 1.5 ADA min-UTxO floor for small outflows", () => {
    expect(computeProtocolFee(10_000_000n, 50)).toBe(DEFAULT_MIN_FEE_LOVELACE);
  });

  it("applies percentage bps above the min floor", () => {
    // 1,000 ADA * 50 bps (0.50%) = 5 ADA
    expect(computeProtocolFee(1_000_000_000n, 50)).toBe(5_000_000n);
  });

  it("clamps excessive fee_bps at MAX_PROTOCOL_FEE_BPS (500 bps / 5%)", () => {
    expect(MAX_PROTOCOL_FEE_BPS).toBe(500);
    // 1,000 ADA * 5% = 50 ADA even if caller passes 9,999 bps
    expect(computeProtocolFee(1_000_000_000n, 9_999)).toBe(50_000_000n);
  });

  it("returns 0 fee for zero outflow or zero fee_bps", () => {
    expect(computeProtocolFee(0n, 50)).toBe(0n);
    expect(computeProtocolFee(500_000_000n, 0)).toBe(0n);
  });

  it("keeps all 3 default VAULT_PRESETS under the 16 KB Cardano L1 inline limit and safe for pre-eval fees", () => {
    for (const preset of VAULT_PRESETS) {
      const budget = estimateInlineScriptBudget(preset.rules);
      expect(budget.fitsInlineL1).toBe(true);
      expect(budget.extraRulesCount).toBeLessThanOrEqual(2);
      expect(budget.estimatedTxBytes).toBeLessThanOrEqual(16_384);
      // T-8.4.1 regression: a tight inline fee_cap (< 5 ADA) fails Mesh pre-eval preliminary fee checks.
      if (preset.rules.fee_cap_lovelace != null) {
        expect(preset.rules.fee_cap_lovelace).toBeGreaterThanOrEqual(5_000_000);
      }
    }
  });

  it("flags 3+ simultaneous inline guardrails as exceeding L1 inline limit", () => {
    const budget = estimateInlineScriptBudget({
      per_tx_limit_lovelace: 100_000_000,
      cooldown_ms: 180_000,
      fee_cap_lovelace: 2_000_000,
    });
    expect(budget.extraRulesCount).toBe(3);
    expect(budget.fitsInlineL1).toBe(false);
  });
});

describe("citaxProtocol — Pre-Flight simulator & Vesting preview", () => {
  it("blocks spends when protocol is paused or violates AI Agent Card guardrails", () => {
    const { vaults } = buildDemoFixtures();
    const agentVault = vaults.find((v) => v.kind === "smart_account")!;
    const allowedVendor = agentVault.rules.allow_list![0]!;

    const ok = simulatePreFlight(agentVault, {
      amountAda: 15,
      recipient: allowedVendor,
      spentInCurrentPeriodAda: 0,
      minutesSinceLastSpend: 60,
      estimatedTxFeeAda: 0.45,
      protocolPaused: false,
      vaultBalanceAda: 186.5,
    });
    expect(ok.allPassed).toBe(true);

    const paused = simulatePreFlight(agentVault, {
      amountAda: 15,
      recipient: allowedVendor,
      spentInCurrentPeriodAda: 0,
      minutesSinceLastSpend: 60,
      estimatedTxFeeAda: 0.45,
      protocolPaused: true,
      vaultBalanceAda: 186.5,
    });
    expect(paused.allPassed).toBe(false);
    expect(paused.checks.some((c) => c.script === "protocol_fee_guard" && !c.passed)).toBe(true);

    const overLimit = simulatePreFlight(agentVault, {
      amountAda: 120,
      recipient: allowedVendor,
      spentInCurrentPeriodAda: 0,
      minutesSinceLastSpend: 60,
      estimatedTxFeeAda: 0.45,
      protocolPaused: false,
      vaultBalanceAda: 500,
    });
    expect(overLimit.allPassed).toBe(false);
    expect(overLimit.checks.some((c) => c.script === "lovelace_spending_limit" && !c.passed)).toBe(true);

    const badRecipient = simulatePreFlight(agentVault, {
      amountAda: 10,
      recipient: "addr_test1qattacker_not_in_allowlist_999999",
      spentInCurrentPeriodAda: 0,
      minutesSinceLastSpend: 60,
      estimatedTxFeeAda: 0.45,
      protocolPaused: false,
      vaultBalanceAda: 186.5,
    });
    expect(badRecipient.allPassed).toBe(false);
    expect(badRecipient.checks.some((c) => c.script === "full_recipient_allow_list" && !c.passed)).toBe(true);
  });

  it("computes linear vesting progress accurately at start, midpoint, and end", () => {
    const stream = { total_lovelace: 60_000_000, start_time_ms: 1_000, end_time_ms: 3_000 };
    expect(computeVestedPreview(stream, 500).progressPct).toBe(0);
    expect(computeVestedPreview(stream, 2_000)).toEqual({
      vestedLovelace: 30_000_000n,
      remainingLovelace: 30_000_000n,
      progressPct: 50,
    });
    expect(computeVestedPreview(stream, 4_000).progressPct).toBe(100);
  });
});

describe("exportCsv & anti-address-poisoning", () => {
  it("detects lookalike address poisoning while ignoring exact trusted matches", () => {
    const trusted =
      "addr_test1qzsuevv3er2xayquzkgtvg3c9pwen6k3ajd3u0vw90dqdcv368s4yd5lth055c6lwuwfhlpn42zajklmmgf5ymsm87vq0f6525";
    const poisoned =
      "addr_test1qzsuevv3er2xayquzkgtvg3c9pwen6k3ajd3u0vw90dqdcv368s4yd5lth055c6lwuwfhlpn42zajkzzzzzzzzzzzzvq0f6525";
    const known = [{ label: "Allowlist #1", address: trusted }];

    expect(detectAddressPoisoning(trusted, known)).toBeNull();
    const warn = detectAddressPoisoning(poisoned, known);
    expect(warn).not.toBeNull();
    expect(warn?.matchedLabel).toBe("Allowlist #1");
    expect(warn?.sharedPrefix).toBeGreaterThanOrEqual(14);
    expect(warn?.sharedSuffix).toBeGreaterThanOrEqual(4);
  });

  it("neutralizes Excel formula injection in exported CSV cells", () => {
    const { vaults, proposals, streams, escrows } = buildDemoFixtures();
    const evilProposal = { ...proposals[0]!, description: "=CMD|' /C calc'!A0" };
    const csv = buildTreasuryAccountingCsv(vaults[0]!, [evilProposal], streams, escrows);
    expect(csv.startsWith("\uFEFFDate_UTC,")).toBe(true);
    expect(csv).toContain("'=CMD|' /C calc'!A0");
  });
});

describe("stakingYield — Self-Funding Staked Treasury", () => {
  it("computes breakeven ADA and marks Pro plan as self-funded above threshold", () => {
    const funded = computeStakedTreasuryYield({
      balanceAda: 60_000,
      apy: 0.03,
      adaUsdPrice: 0.45,
      proPlanUsdMonthly: 49,
    });
    expect(funded.annualYieldAda).toBeCloseTo(1_800, 5);
    expect(funded.monthlyYieldAda).toBeCloseTo(150, 5);
    expect(funded.monthlyYieldUsd).toBeCloseTo(67.5, 5);
    expect(funded.coversProPlan).toBe(true);
    expect(funded.breakEvenProAda).toBe(43_556);

    const small = computeStakedTreasuryYield({
      balanceAda: 10_000,
      apy: 0.03,
      adaUsdPrice: 0.45,
      proPlanUsdMonthly: 49,
    });
    expect(small.coversProPlan).toBe(false);
    expect(small.netMonthlySurplusUsd).toBeLessThan(0);
  });
});

describe("liveUtxos — CIP-30 stale UTxO filtering", () => {
  it("strips spent UTxOs from wallet.getUtxos() when confirmed absent on provider", async () => {
    const addr = "addr_test1qwallet0001";
    const stale = makeUtxo("aa".repeat(32), 0, addr);
    const live = makeUtxo("bb".repeat(32), 1, addr);

    expect(intersectLiveUtxos([stale, live], [live])).toEqual([live]);

    const filtered = await fetchLiveWalletUtxos(
      { getUtxos: async () => [stale, live] },
      { fetchAddressUTxOs: async () => [live] },
      addr,
    );
    expect(filtered).toEqual([live]);
  });

  it("falls back safely to wallet UTxOs when the provider fails", async () => {
    const addr = "addr_test1qwallet0002";
    const u1 = makeUtxo("cc".repeat(32), 0, addr);
    const fallback = await fetchLiveWalletUtxos(
      { getUtxos: async () => [u1] },
      {
        fetchAddressUTxOs: async () => {
          throw new Error("provider 503");
        },
      },
      addr,
    );
    expect(fallback).toEqual([u1]);
  });
});

describe("citax — liveBlocker", () => {
  it("returns a clear blocker message when no CIP-30 wallet session is connected", () => {
    const blocker = liveBlocker(null);
    expect(typeof blocker).toBe("string");
    expect(blocker!.length).toBeGreaterThan(0);
  });
});

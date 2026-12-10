import { serializeData } from "@meshsdk/core";
import { walletDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { settingsRefFor } from "./protocol-settings.js";
import {
  advanceSpenderStates,
  decodeVaultState,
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

  it("round-trips spender states through the wallet datum", () => {
    const s = vaultScripts(DEP, 0);
    const state = { window: { lastUpper: 42 }, period: { period: 86_400_000, accSpend: 7 } };
    const cbor = serializeData(walletDatumToData(walletDatumFor(s, state)), "Mesh");
    expect(decodeVaultState(s, cbor)).toEqual(state);
  });
});

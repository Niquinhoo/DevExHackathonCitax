import { serializeData } from "@meshsdk/core";
import { settingsDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  assertProtocolSettings,
  computeFee,
  decodeProtocolSettings,
  type ProtocolSettingsValue,
  protocolSettingsToData,
  type SettingsDeployment,
  settingsRefFor,
} from "./protocol-settings.js";

// Offline: script derivation, datum codec and fee math are pure.
const DEPLOYMENT: SettingsDeployment = {
  seedUtxo: { txHash: "00".repeat(32), outputIndex: 0 },
  authKeyHash: "00".repeat(28),
  applyDelay: 0,
};
// Enterprise and base test addresses (key payment; base adds a stake key).
const ENTERPRISE = "addr_test1vpu5vlrf4xkxv2qpwngf6cjhtw542ayty80v8dyr49rf5eg57c2qv";
const VALUE: ProtocolSettingsValue = {
  paused: false,
  feeBps: 50,
  minFeeLovelace: 1_500_000n,
  feeCollector: ENTERPRISE,
};

const datumCbor = (current: ProtocolSettingsValue, next?: ProtocolSettingsValue) =>
  serializeData(
    settingsDatumToData({
      current: protocolSettingsToData(current),
      next: next ? protocolSettingsToData(next) : null,
      nextApply: next ? 1_700_000_000_000 : null,
    }),
    "Mesh",
  );

describe("ProtocolSettings", () => {
  it("derives a unique settings NFT per seed", () => {
    const a = settingsRefFor(DEPLOYMENT, 0);
    const b = settingsRefFor({ ...DEPLOYMENT, seedUtxo: { ...DEPLOYMENT.seedUtxo, outputIndex: 1 } }, 0);
    expect(a.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(a.tokenName).toBe("73657474696e6773");
    expect(a.address.startsWith("addr_test")).toBe(true);
    expect(b.policyId).not.toBe(a.policyId);
  });

  it("round-trips the value and a pending proposal through the datum", () => {
    const next = { ...VALUE, paused: true, feeBps: 120 };
    const { state } = decodeProtocolSettings(datumCbor(VALUE, next), 0);
    expect(state).toEqual({ current: VALUE, pending: { value: next, applyAfter: 1_700_000_000_000 } });
  });

  it("re-encodes the decoded datum byte for byte", () => {
    const cbor = datumCbor(VALUE);
    const { datum } = decodeProtocolSettings(cbor, 0);
    expect(serializeData(settingsDatumToData(datum), "Mesh")).toBe(cbor);
  });

  it("rejects a value that is not a ProtocolSettings record", () => {
    const cbor = serializeData(
      settingsDatumToData({ current: { alternative: 0, fields: [{ alternative: 0, fields: [] }] }, next: null, nextApply: null }),
      "Mesh",
    );
    expect(() => decodeProtocolSettings(cbor, 0)).toThrow(/not a ProtocolSettings record/);
  });

  it("enforces the on-chain fee bounds", () => {
    expect(() => assertProtocolSettings({ ...VALUE, feeBps: 501 })).toThrow(/fee_bps/);
    expect(() => assertProtocolSettings({ ...VALUE, feeBps: -1 })).toThrow(/fee_bps/);
    expect(() => assertProtocolSettings({ ...VALUE, minFeeLovelace: -1n })).toThrow(/min_fee/);
    expect(() => assertProtocolSettings(VALUE)).not.toThrow();
  });

  it("computes fees like compute_fee on-chain", () => {
    expect(computeFee(100_000_000n, VALUE)).toBe(1_500_000n); // 0.5% = 0.5 ADA < floor
    expect(computeFee(1_000_000_000n, VALUE)).toBe(5_000_000n); // 0.5% of 1000 ADA
    expect(computeFee(1_000_000_000n, { ...VALUE, feeBps: 0 })).toBe(0n);
    expect(computeFee(0n, VALUE)).toBe(0n);
  });
});

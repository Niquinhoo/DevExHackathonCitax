import { type IFetcher, serializeData, type UTxO } from "@meshsdk/core";
import { vestingDatumToData } from "@contracts-library/meshjs";
import { describe, expect, it } from "vitest";

import {
  computeVestedPreview,
  decodeVestingDatum,
  findPayrolls,
  lovelaceOf,
  payrollDatum,
  payrollLockParts,
} from "./payroll.js";

const T0 = 1_800_000_000_000;
const DAY = 86_400_000;
const TERMS = {
  beneficiary: { kind: "key", hash: "11".repeat(28) },
  locker: { kind: "script", hash: "22".repeat(28) },
  amountLovelace: 300_000_000n,
  startTime: T0,
  endTime: T0 + 30 * DAY,
  recoveryTime: T0 + 60 * DAY,
} as const;

describe("Payroll (Linear Vesting)", () => {
  it("round-trips the vesting datum", () => {
    const datum = payrollDatum(TERMS);
    expect(decodeVestingDatum(serializeData(vestingDatumToData(datum), "Mesh"))).toEqual(datum);
  });

  it("previews the linear schedule", () => {
    const datum = payrollDatum(TERMS);
    expect(computeVestedPreview(datum, T0 - 1).claimableLovelace).toBe(0n);
    const half = computeVestedPreview(datum, T0 + 15 * DAY);
    expect(half.vestedLovelace).toBe(150_000_000n);
    expect(half.percentVested).toBe(50);
    // After a 100 ADA claim at day 15, only 50 ADA more is claimable.
    expect(computeVestedPreview(datum, T0 + 15 * DAY, 200_000_000n).claimableLovelace).toBe(50_000_000n);
    expect(computeVestedPreview(datum, T0 + 31 * DAY).claimableLovelace).toBe(300_000_000n);
  });

  it("rejects bad schedules and amounts", () => {
    expect(() => payrollDatum({ ...TERMS, amountLovelace: 0n })).toThrow(/> 0/);
    expect(() => payrollLockParts({ ...TERMS, recoveryTime: TERMS.endTime }, 0)).toThrow(/schedule/);
    expect(payrollLockParts(TERMS, 0)).toHaveLength(1);
  });

  it("extracts lovelaceOf, rejects invalid datums, and filters findPayrolls by beneficiary", async () => {
    const validCbor = serializeData(vestingDatumToData(payrollDatum(TERMS)), "Mesh");
    const otherCbor = serializeData(
      vestingDatumToData(payrollDatum({ ...TERMS, beneficiary: { kind: "key", hash: "99".repeat(28) } })),
      "Mesh",
    );
    const utxos: UTxO[] = [
      {
        input: { txHash: "aa".repeat(32), outputIndex: 0 },
        output: { address: "addr_test1", amount: [{ unit: "lovelace", quantity: "300000000" }], plutusData: validCbor },
      },
      {
        input: { txHash: "bb".repeat(32), outputIndex: 0 },
        output: { address: "addr_test1", amount: [{ unit: "lovelace", quantity: "100000000" }], plutusData: otherCbor },
      },
      {
        input: { txHash: "cc".repeat(32), outputIndex: 0 },
        output: { address: "addr_test1", amount: [], plutusData: "d87980" },
      },
      {
        input: { txHash: "dd".repeat(32), outputIndex: 0 },
        output: { address: "addr_test1", amount: [] },
      },
    ];

    expect(lovelaceOf(utxos[0]!)).toBe(300_000_000n);
    expect(lovelaceOf(utxos[3]!)).toBe(0n);
    expect(() => decodeVestingDatum("d87980")).toThrow(/VestingDatum/);

    const fetcher = { fetchAddressUTxOs: async () => utxos } as unknown as IFetcher;
    const all = await findPayrolls(fetcher, 0);
    expect(all).toHaveLength(2);
    const filtered = await findPayrolls(fetcher, 0, TERMS.beneficiary.hash);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.utxo.input.txHash).toBe("aa".repeat(32));
  });
});

import { serializeData } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { decodeEscrowDatum, escrowAddress, escrowDatumToData, escrowLockParts, type EscrowTerms } from "./escrow.js";

const PROTOCOL = { policyId: "aa".repeat(28), tokenName: "73657474696e6773" };
const TERMS: EscrowTerms = {
  payer: { kind: "key", hash: "01".repeat(28) },
  payee: "addr_test1vpu5vlrf4xkxv2qpwngf6cjhtw542ayty80v8dyr49rf5eg57c2qv",
  arbiter: { kind: "script", hash: "02".repeat(28) },
  amountLovelace: 500_000_000n,
  deadline: 1_797_000_000_000,
  milestoneHash: "deadbeef",
};

describe("milestone escrow", () => {
  it("round-trips the datum", () => {
    expect(decodeEscrowDatum(serializeData(escrowDatumToData(TERMS), "Mesh"), 0)).toEqual(TERMS);
  });

  it.runIf(hasBundledBlueprint())("parameterises the script by the settings NFT", () => {
    const a = escrowAddress(PROTOCOL, 0);
    expect(a.startsWith("addr_test1w")).toBe(true);
    expect(escrowAddress({ ...PROTOCOL, policyId: "bb".repeat(28) }, 0)).not.toBe(a);
  });

  it.runIf(hasBundledBlueprint())("validates terms before locking", () => {
    expect(() => escrowLockParts({ ...TERMS, amountLovelace: 1_000_000n }, PROTOCOL, 0)).toThrow(/>=/);
    expect(() => escrowLockParts({ ...TERMS, milestoneHash: "xyz" }, PROTOCOL, 0)).toThrow(/hex/);
    expect(escrowLockParts(TERMS, PROTOCOL, 0)).toHaveLength(1);
  });
});

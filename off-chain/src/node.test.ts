import type { UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { inlineDatumOnly } from "./node.js";

const utxo = (output: Partial<UTxO["output"]>): UTxO => ({
  input: { txHash: "00".repeat(32), outputIndex: 0 },
  output: { address: "addr_test1", amount: [{ unit: "lovelace", quantity: "2000000" }], ...output },
});

describe("inlineDatumOnly", () => {
  it("drops the reported hash of an inline datum", () => {
    const out = inlineDatumOnly(utxo({ plutusData: "d87980", dataHash: "ab".repeat(32) })).output;
    expect(out.plutusData).toBe("d87980");
    expect("dataHash" in out).toBe(false);
  });

  it("keeps a hash-only datum and a datum-less output as they are", () => {
    const hashed = utxo({ dataHash: "ab".repeat(32) });
    const bare = utxo({});
    expect(inlineDatumOnly(hashed)).toBe(hashed);
    expect(inlineDatumOnly(bare)).toBe(bare);
  });
});

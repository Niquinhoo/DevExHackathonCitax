import { describe, expect, it } from "vitest";

import { type Blueprint, findValidator, hasBundledBlueprint, LANGUAGE_VERSION } from "./blueprint.js";

const SAMPLE_BLUEPRINT: Blueprint = {
  validators: [
    { title: "protocol_fee_guard.protocol_fee_guard.withdraw", compiledCode: "aa11" },
    { title: "milestone_escrow.milestone_escrow.spend", compiledCode: "bb22" },
  ],
};

describe("blueprint helpers", () => {
  it("exposes Plutus V3 and reports whether a blueprint is bundled", () => {
    expect(LANGUAGE_VERSION).toBe("V3");
    expect(typeof hasBundledBlueprint()).toBe("boolean");
  });

  it("matches validators by exact title or dot-prefixed suffix", () => {
    expect(findValidator("protocol_fee_guard.protocol_fee_guard.withdraw", SAMPLE_BLUEPRINT)).toBe("aa11");
    expect(findValidator("milestone_escrow.spend", SAMPLE_BLUEPRINT)).toBe("bb22");
  });

  it("throws actionable errors when blueprint is null or validator is missing", () => {
    expect(() => findValidator("milestone_escrow.spend", null)).toThrow(/No blueprint was bundled/);
    expect(() => findValidator("unknown.spend", SAMPLE_BLUEPRINT)).toThrow(/Validator "unknown\.spend" not found/);
  });
});

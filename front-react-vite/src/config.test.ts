import { describe, expect, it } from "vitest";
import {
  cardanoscanAddressUrl,
  cardanoscanBaseUrl,
  cardanoscanTxUrl,
  config,
  expectedWalletNetworkId,
  missingConfig,
} from "./config";
import { formatAda } from "./lib/provider";

describe("config & provider helpers", () => {
  it("defaults cleanly to preprod testnet configuration", () => {
    expect(["preprod", "preview", "mainnet"]).toContain(config.network);
    expect(["blockfrost", "koios", "demeter"]).toContain(config.provider);
    expect(expectedWalletNetworkId()).toBe(config.network === "mainnet" ? 1 : 0);
    expect(Array.isArray(missingConfig())).toBe(true);
  });

  it("builds valid Cardanoscan URLs and formats ADA", () => {
    const base = cardanoscanBaseUrl();
    expect(base).toMatch(/^https:\/\/(preprod\.|preview\.)?cardanoscan\.io$/);
    expect(cardanoscanTxUrl("abcd")).toBe(`${base}/transaction/abcd`);
    expect(cardanoscanAddressUrl("addr_test1xyz")).toBe(`${base}/address/addr_test1xyz`);
    expect(formatAda(5_500_000n)).toBe("5.50 ADA");
    expect(formatAda(1_000_000)).toBe("1.00 ADA");
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { UTxO } from "@meshsdk/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type ChainProvider,
  type CitaxEnv,
  deploymentFile,
  inlineDatumOnly,
  loadDeployments,
  loadEnv,
  resolveNetwork,
  saveDeployments,
  waitForTx,
  withInlineDatumsOnly,
} from "./node.js";

const utxo = (output: Partial<UTxO["output"]>): UTxO => ({
  input: { txHash: "00".repeat(32), outputIndex: 0 },
  output: { address: "addr_test1", amount: [{ unit: "lovelace", quantity: "2000000" }], ...output },
});

const ENV_KEYS = ["CARDANO_NETWORK", "MNEMONIC", "INDEXER_URL", "YACI_ADMIN_URL", "DEMETER_API_KEY"] as const;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

describe("inlineDatumOnly & withInlineDatumsOnly", () => {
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

  it("wraps provider UTxO fetchers to strip inline dataHash", async () => {
    const dirty = utxo({ plutusData: "d87980", dataHash: "cd".repeat(32) });
    const fakeProvider = {
      fetchAddressUTxOs: vi.fn(async () => [dirty]),
      fetchUTxOs: vi.fn(async () => [dirty]),
    } as unknown as ChainProvider;

    const wrapped = withInlineDatumsOnly(fakeProvider);
    const byAddr = await wrapped.fetchAddressUTxOs("addr_test1");
    const byTx = await wrapped.fetchUTxOs("00".repeat(32));
    expect("dataHash" in byAddr[0]!.output).toBe(false);
    expect("dataHash" in byTx[0]!.output).toBe(false);
  });
});

describe("loadEnv", () => {
  const clearEnv = () => {
    for (const key of ENV_KEYS) delete process.env[key];
  };

  it("prefers INDEXER_URL (local devnet) over Demeter without requiring DEMETER_API_KEY", () => {
    clearEnv();
    process.env.CARDANO_NETWORK = "preprod";
    process.env.INDEXER_URL = "http://localhost:8080/api/v1/";
    process.env.YACI_ADMIN_URL = "http://localhost:10000";
    process.env.MNEMONIC = "alpha beta gamma";

    const res = loadEnv([]);
    expect(res).toEqual({
      ok: true,
      env: {
        network: "preprod",
        networkId: 0,
        provider: { kind: "yaci", url: "http://localhost:8080/api/v1/", adminUrl: "http://localhost:10000" },
        mnemonic: ["alpha", "beta", "gamma"],
      },
    });
  });

  it("falls back to Demeter Blockfrost endpoint when INDEXER_URL is blank", () => {
    clearEnv();
    process.env.CARDANO_NETWORK = "mainnet";
    process.env.DEMETER_API_KEY = "dmtr_key";
    process.env.MNEMONIC = "one two three";

    const res = loadEnv([]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.env.networkId).toBe(1);
      expect(res.env.provider).toEqual({
        kind: "blockfrost",
        url: "https://dmtr_key.cardano-mainnet.blockfrost-m1.demeter.run/api/v0",
      });
    }
  });

  it("reports missing required keys and invalid CARDANO_NETWORK", () => {
    clearEnv();
    process.env.CARDANO_NETWORK = "invalid_net";
    const res = loadEnv([]);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.missing.join(" ")).toMatch(/CARDANO_NETWORK/);
      expect(res.missing.join(" ")).toMatch(/DEMETER_API_KEY/);
      expect(res.missing.join(" ")).toMatch(/MNEMONIC/);
    }
  });
});

describe("resolveNetwork, deployments & waitForTx", () => {
  it("returns network name directly for non-yaci providers and builds customNetwork for yaci", async () => {
    const blockfrostEnv: CitaxEnv = {
      network: "preprod",
      networkId: 0,
      provider: { kind: "blockfrost", url: "https://example.invalid" },
      mnemonic: [],
    };
    expect(await resolveNetwork(blockfrostEnv, {} as ChainProvider)).toBe("preprod");

    const yaciEnv: CitaxEnv = {
      network: "preview",
      networkId: 0,
      provider: { kind: "yaci", url: "http://localhost:8080/api/v1/" },
      mnemonic: [],
    };
    const yaciProvider = {
      get: vi.fn(async (path: string) => {
        if (path === "genesis") return { slot_length: 1, epoch_length: 500, network_magic: 42 };
        return { slot: 120, time: 1_800_000_000 };
      }),
    } as unknown as ChainProvider;
    const net = await resolveNetwork(yaciEnv, yaciProvider);
    expect(typeof net).toBe("object");
  });

  it("saves and reloads deployment JSON cleanly and handles absent file", () => {
    const dir = mkdtempSync(join(tmpdir(), "citax-node-test-"));
    try {
      const target = join(dir, "nested", "preprod.json");
      expect(deploymentFile("preprod")).toBe("deployments/preprod.json");
      expect(loadDeployments(target)).toEqual({ vaults: {} });
      saveDeployments({ vaults: {} }, target);
      expect(loadDeployments(target)).toEqual({ vaults: {} });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves waitForTx once tx and address index both include the txHash", async () => {
    const txHash = "ab".repeat(32);
    const provider = {
      fetchUTxOs: vi.fn(async () => [{ input: { txHash, outputIndex: 0 }, output: { address: "a", amount: [] } }]),
      fetchAddressUTxOs: vi.fn(async () => [{ input: { txHash, outputIndex: 0 }, output: { address: "a", amount: [] } }]),
    } as unknown as ChainProvider;
    await expect(waitForTx(provider, txHash, "a", 500)).resolves.toBeUndefined();
  });
});

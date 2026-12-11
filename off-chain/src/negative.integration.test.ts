import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { buildApproveEscrowTx, buildLockEscrowTx, buildRefundEscrowTx, findEscrows } from "./escrow.js";
import { resolveNetwork, waitForTx, withInlineDatumsOnly } from "./node.js";
import {
  chainTime,
  launchProtocolSettings,
  paymentKeyHash,
  ProtocolSettings,
  settingsRefFor,
} from "./protocol-settings.js";
import {
  buildInlineAiAgentCardRules,
  buildVaultSpendTx,
  createVault,
  createVaultSettings,
  depositToVault,
} from "./vault.js";

// Adversarial / negative E2E suite on a live local Yaci DevKit node (T-13.4).
// Proves that real Cardano L1 script evaluation rejects:
//   1. AI Agent Card spend exceeding `lovelace_spending_limit` (150 ADA > 100 ADA cap)
//   2. AI Agent Card spend to a non-allowlisted attacker address (even below the cap)
//   3. `milestone_escrow.Approve` while `ProtocolSettings.pause_protocol == true`
//      and `milestone_escrow.Refund` attempted before `deadline`
//
// Runs only when INDEXER_URL is set and blueprint/plutus.json is bundled.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const ADA = 1_000_000n;
const TTL = 120_000;

async function waitUntilFunded(provider: YaciProvider, address: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const utxos = await provider.fetchAddressUTxOs(address).catch(() => []);
    if (utxos.length > 0) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Wallet ${address} was not funded by Yaci faucet within 30s`);
}

describe.runIf(canRun)("Citax Vault adversarial / negative E2E on Yaci devnet (T-13.4)", () => {
  it(
    "rejects overspend, unauthorized recipient, paused Approve and early Refund on-chain",
    async () => {
      const provider = withInlineDatumsOnly(new YaciProvider(indexerUrl, adminUrl));
      const network = await resolveNetwork(
        {
          network: "preview",
          networkId: 0,
          provider: { kind: "yaci", url: indexerUrl, adminUrl },
          mnemonic: [],
        },
        provider,
      );

      const newWallet = async () => {
        const w = new MeshWallet({
          networkId: 0,
          fetcher: provider,
          submitter: provider,
          key: { type: "mnemonic", words: MeshWallet.brew() as string[] },
        });
        await w.init();
        return w;
      };

      const [admin, agent, vendor, attacker, collector, contractor] = await Promise.all(
        Array.from({ length: 6 }, newWallet),
      );
      const addr = async (w: MeshWallet) => w.getChangeAddress();
      const key = async (w: MeshWallet) => paymentKeyHash(await addr(w));

      await provider.addressTopup(await addr(admin), "5000");
      await provider.addressTopup(await addr(agent), "1000");
      await waitUntilFunded(provider, await addr(admin));
      await waitUntilFunded(provider, await addr(agent));

      const send = async (built: BuiltTx, payer = admin) => {
        await built.sign({ signers: [payer] });
        await built.submit();
        await waitForTx(provider, built.txHash, await addr(payer));
        return built.txHash;
      };

      const input = { provider, wallet: admin, network };

      // Setup: launch ProtocolSettings + L1-safe inline AI Agent Card (100 ADA cap + allowList)
      const launched = await launchProtocolSettings({
        ...input,
        value: { feeCollector: await addr(collector) },
      });
      await send(launched.built);
      const protocol = settingsRefFor(launched.deployment, 0);

      const agentKey = await key(agent);
      const agentAddr = await addr(agent);
      const vendorAddr = await addr(vendor);
      const attackerAddr = await addr(attacker);
      const collectorAddr = await addr(collector);

      const rules = buildInlineAiAgentCardRules({
        maxPerTxLovelace: Number(100n * ADA),
        allowedVendors: [vendorAddr, agentAddr, collectorAddr],
      });

      const cfg = await createVaultSettings(input, { members: [agentKey], threshold: 1 });
      await send(cfg.built);
      const minted = await createVault(
        { ...input, protocol },
        { config: cfg.config, members: [agentKey], threshold: 1, rules },
      );
      await send(minted.built);
      const cardDep = minted.deployment;
      await send(await depositToVault(input, cardDep, 300n * ADA));

      const agentInput = { provider, wallet: agent, network, deployment: cardDep };

      // Negative Case 1: AI Agent attempts 150 ADA spend (> 100 ADA spendingLimit) -> MUST REJECT
      await expect(
        (async () => {
          const tx = await buildVaultSpendTx(
            agentInput,
            { toAddress: vendorAddr, amountLovelace: 150n * ADA },
            { signers: [agentKey], ttlMs: TTL },
          );
          await send(tx, agent);
        })(),
      ).rejects.toThrow();

      // Negative Case 2: AI Agent attempts 15 ADA spend (< cap) to non-allowlisted attacker -> MUST REJECT
      await expect(
        (async () => {
          const tx = await buildVaultSpendTx(
            agentInput,
            { toAddress: attackerAddr, amountLovelace: 15n * ADA },
            { signers: [agentKey], ttlMs: TTL },
          );
          await send(tx, agent);
        })(),
      ).rejects.toThrow();

      // Negative Case 3: milestone_escrow early Refund (before deadline) & paused Approve -> MUST REJECT
      const now = await chainTime(provider);
      const farDeadline = now + 3_600_000;
      const lock = await buildLockEscrowTx(input, {
        protocol,
        payer: { kind: "key", hash: await key(admin) },
        payeeAddress: await addr(contractor),
        arbiter: { kind: "key", hash: await key(admin) },
        milestoneHash: "deadbeef".repeat(8),
        amountLovelace: 20n * ADA,
        deadline: farDeadline,
      });
      await send(lock.built);

      const escrows = await findEscrows(provider, protocol, network);
      const target = escrows.find((e) => e.utxo.input.txHash === lock.built.txHash);
      expect(target).toBeDefined();

      // 3a: Refund before deadline must fail on-chain
      await expect(
        (async () => {
          const earlyRefund = await buildRefundEscrowTx(input, protocol, target!, {
            ttlMs: TTL,
          });
          await send(earlyRefund, admin);
        })(),
      ).rejects.toThrow();

      // 3b: Approve while ProtocolSettings is paused must fail on-chain
      const ps = new ProtocolSettings(launched.deployment, input);
      const prop = await ps.propose({
        feeBps: 50,
        minFeeLovelace: 1_500_000n,
        feeCollector: collectorAddr,
        pauseProtocol: true,
      });
      await send(prop.built);
      await send((await ps.apply()).built);

      await expect(
        (async () => {
          const pausedApprove = await buildApproveEscrowTx(input, protocol, target!, {
            ttlMs: TTL,
          });
          await send(pausedApprove, admin);
        })(),
      ).rejects.toThrow();
    },
    300_000,
  );
});

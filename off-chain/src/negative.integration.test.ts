import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, MeshWallet, type UTxO, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { buildApproveEscrowTx, buildLockEscrowTx, buildRefundEscrowTx, findEscrows } from "./escrow.js";
import { resolveNetwork, waitForTx, waitUntil, withInlineDatumsOnly } from "./node.js";
import { lovelaceOf } from "./payroll.js";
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
  fetchVault,
} from "./vault.js";

// Adversarial / negative E2E suite on a live local Yaci DevKit node (T-13.4).
// Each attack is paired with a positive control, so a rejection can only come
// from the rule under test, never from a broken setup or a wrong call:
//   1. AI Agent Card overspend (150 ADA > 100 ADA cap): refused by the
//      off-chain mirror of `lovelace_spending_limit`.
//   2. AI Agent Card payment to a non-allowlisted attacker (below the cap):
//      refused when the builder evaluates `full_recipient_allow_list` (the
//      same UPLC the ledger runs). Control: the same spend to the vendor lands.
//   3. Early `milestone_escrow.Refund`: refused off-chain, and refused by the
//      node when forced (validity interval not yet open).
//   4. `milestone_escrow.Approve` while `ProtocolSettings` is paused: refused.
//      Control: after unpausing, the same Approve lands and pays the contractor.
// The vault and the escrow must be untouched after every refused attempt.
//
// Runs only when INDEXER_URL is set and blueprint/plutus.json is bundled.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const ADA = 1_000_000n;
// Devnet safe zone is 300 slots: a 30-min validity window is past its horizon.
const TTL = 120_000;
// Devnet blocks come every second or so: a short propose TTL keeps pause/unpause fast.
const PROPOSE_TTL = 20_000;

describe.runIf(canRun)("Citax Vault adversarial / negative E2E on Yaci devnet (T-13.4)", () => {
  it(
    "rejects overspend, unauthorized recipient, early Refund and paused Approve",
    async () => {
      const provider = withInlineDatumsOnly(new YaciProvider(indexerUrl, adminUrl));
      const network = await resolveNetwork(
        { network: "preview", networkId: 0, provider: { kind: "yaci", url: indexerUrl, adminUrl }, mnemonic: [] },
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

      // Setup: ProtocolSettings + L1-safe inline AI Agent Card (100 ADA cap + allowList).
      const launched = await launchProtocolSettings({ ...input, value: { feeCollector: await addr(collector) } });
      await send(launched.built);
      const protocol = settingsRefFor(launched.deployment, 0);

      const agentKey = await key(agent);
      const agentAddr = await addr(agent);
      const vendorAddr = await addr(vendor);
      const attackerAddr = await addr(attacker);
      const contractorAddr = await addr(contractor);

      const rules = buildInlineAiAgentCardRules({
        maxPerTxLovelace: Number(100n * ADA),
        allowedVendors: [vendorAddr, agentAddr],
      });
      const cfg = await createVaultSettings(input, { members: [agentKey], threshold: 1 });
      await send(cfg.built);
      const minted = await createVault(
        { ...input, protocol },
        { config: cfg.config, members: [agentKey], threshold: 1, rules },
      );
      await send(minted.built);
      const card = minted.deployment;
      await send(await depositToVault(input, card, 300n * ADA));

      const agentInput = { provider, wallet: agent, network, deployment: card };
      const cardBefore = (await fetchVault(input, card)).lovelace;
      expect(cardBefore).toBeGreaterThanOrEqual(300n * ADA);

      // 1. Overspend: 150 ADA > 100 ADA per-tx cap.
      await expect(
        buildVaultSpendTx(agentInput, { address: vendorAddr, lovelace: 150n * ADA }, { signers: [agentKey], ttlMs: TTL }),
      ).rejects.toThrow(/spending limit/i);

      // 2. Unauthorized recipient: 15 ADA (below the cap) to an address off the allow list.
      const attack = await buildVaultSpendTx(
        agentInput,
        { address: attackerAddr, lovelace: 15n * ADA },
        { signers: [agentKey], ttlMs: TTL },
      ).then(
        () => null,
        (err: unknown) => err,
      );
      // A withdraw-0 rule script fails: the allow list, as the cap is not reached.
      expect(String(attack)).toMatch(/withdrawal: script evaluation failed/);
      expect(await balance(provider, attackerAddr)).toBe(0n);
      expect((await fetchVault(input, card)).lovelace).toBe(cardBefore);

      // Control for 1–2: the same 15 ADA to the allowlisted vendor lands.
      const legit = await buildVaultSpendTx(
        agentInput,
        { address: vendorAddr, lovelace: 15n * ADA },
        { signers: [agentKey], ttlMs: TTL },
      );
      await send(legit.built, agent);
      expect(await balance(provider, vendorAddr)).toBe(15n * ADA);

      // 3. Early Refund on an escrow whose deadline is an hour away.
      const deadline = (await chainTime(provider)) + 3_600_000;
      const escrowInput = { ...input, protocol };
      const lockTx = await send(
        await buildLockEscrowTx(escrowInput, {
          payer: { kind: "key", hash: await key(admin) },
          payee: contractorAddr,
          arbiter: { kind: "key", hash: await key(admin) },
          amountLovelace: 20n * ADA,
          deadline,
          milestoneHash: "deadbeef".repeat(8),
        }),
      );
      const escrow = await escrowFrom(provider, protocol, lockTx);

      await expect(buildRefundEscrowTx(escrowInput, escrow)).rejects.toThrow(/Refund opens at/);
      // Forced past the off-chain check, the node refuses it: the validity interval is not open yet.
      const forced = await buildRefundEscrowTx(escrowInput, escrow, { now: deadline });
      await forced.sign({ signers: [admin] });
      await expect(forced.submit()).rejects.toThrow(/ledger refused the transaction/);
      expect((await escrowFrom(provider, protocol, lockTx)).input).toEqual(escrow.input);

      // 4. Approve while the protocol is paused.
      const settings = new ProtocolSettings({ ...input, deployment: launched.deployment });
      const pause = await settings.propose({ paused: true }, undefined, PROPOSE_TTL);
      await send(pause.built);
      await waitUntil(provider, pause.applyAfter);
      await send(await settings.apply());
      expect((await settings.read()).current.paused).toBe(true);

      await expect(buildApproveEscrowTx(escrowInput, escrow, { approver: "payer" })).rejects.toThrow(/paused/i);
      expect((await escrowFrom(provider, protocol, lockTx)).input).toEqual(escrow.input);

      // Control for 4: unpause, and the same Approve lands and pays the contractor.
      const unpause = await settings.propose({ paused: false }, undefined, PROPOSE_TTL);
      await send(unpause.built);
      await waitUntil(provider, unpause.applyAfter);
      await send(await settings.apply());
      expect((await settings.read()).current.paused).toBe(false);

      await send(await buildApproveEscrowTx(escrowInput, escrow, { approver: "payer" }));
      expect(await balance(provider, contractorAddr)).toBeGreaterThan(0n);
      expect((await findEscrows(provider, protocol, 0)).some((e) => e.utxo.input.txHash === lockTx)).toBe(false);
    },
    10 * 60_000,
  );
});

async function waitUntilFunded(provider: YaciProvider, address: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    if ((await provider.fetchAddressUTxOs(address)).length > 0) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${address} was not funded`);
}

async function balance(provider: YaciProvider, address: string): Promise<bigint> {
  return (await provider.fetchAddressUTxOs(address)).reduce((sum, u) => sum + lovelaceOf(u), 0n);
}

async function escrowFrom(
  provider: YaciProvider,
  protocol: { policyId: string; tokenName: string },
  txHash: string,
): Promise<UTxO> {
  const found = await findEscrows(provider, protocol, 0);
  const hit = found.find((e) => e.utxo.input.txHash === txHash);
  if (!hit) throw new Error(`No escrow output in ${txHash}`);
  return hit.utxo;
}

import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { type BuiltTx, MeshWallet, type UTxO, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./blueprint.js";
import { buildApproveEscrowTx, buildLockEscrowTx, buildRefundEscrowTx, findEscrows } from "./escrow.js";
import { resolveNetwork, waitForTx, waitUntil, withInlineDatumsOnly } from "./node.js";
import { buildClaimPayrollTx, findPayrolls, lovelaceOf } from "./payroll.js";
import {
  chainTime,
  launchProtocolSettings,
  paymentKeyHash,
  ProtocolSettings,
  settingsRefFor,
} from "./protocol-settings.js";
import {
  buildAiAgentCardRules,
  buildBatchFundPayrollFromVaultTx,
  buildFundEscrowFromVaultTx,
  buildFundPayrollFromVaultTx,
  buildInlineAiAgentCardRules,
  buildPublishVaultRefScriptsTx,
  buildVaultSpendTx,
  createVault,
  createVaultSettings,
  depositToVault,
  fetchVault,
  prepareVaultDeployment,
  type RefScriptRefs,
} from "./vault.js";

// End-to-end on a local Yaci devnet (spec §5): ProtocolSettings → 2-of-3 Main
// Treasury → deposit → atomic payroll fund signed partially by two members →
// claim → atomic escrow fund → approve (fee to collector) → escrow refund after
// the deadline while the protocol is paused. Runs only when INDEXER_URL points
// at a devnet with its faucet (YACI_ADMIN_URL) and the blueprint is bundled;
// skips otherwise so `just test` stays green without a devnet.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}
const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();
const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";
if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  it("must run under CARDANO_INIT_REQUIRE_DEVNET", () => {
    throw new Error("Devnet is live but no blueprint is bundled: build on-chain first.");
  });
}

const ADA = 1_000_000n;
// Devnet safe zone is 300 slots: a 30-min validity window is past its horizon.
const TTL = 120_000;

describe.runIf(canRun)("Citax Vault on a Yaci devnet", () => {
  it(
    "runs the full treasury → payroll → escrow flow",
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
      const [admin, m2, m3, employee, contractor, collector, agent, vendor, attacker] = await Promise.all(
        Array.from({ length: 9 }, newWallet),
      );
      const addr = async (w: MeshWallet) => w.getChangeAddress();
      const key = async (w: MeshWallet) => paymentKeyHash(await addr(w));
      for (const w of [admin, employee, agent]) await provider.addressTopup(await addr(w), "5000");
      await waitUntilFunded(provider, await addr(admin));
      await waitUntilFunded(provider, await addr(employee));
      await waitUntilFunded(provider, await addr(agent));

      const send = async (built: BuiltTx, payer = admin) => {
        await built.sign({ signers: [payer] });
        await built.submit();
        await waitForTx(provider, built.txHash, await addr(payer));
        return built.txHash;
      };
      const input = { provider, wallet: admin, network };

      // 1. Global ProtocolSettings: 0.5% fee, 1.5 ADA floor, separate collector.
      const launched = await launchProtocolSettings({ ...input, value: { feeCollector: await addr(collector) } });
      await send(launched.built);
      const protocol = settingsRefFor(launched.deployment, 0);

      // 2. Main Treasury: 2-of-3 (admin, m2, m3).
      const members = [await key(admin), await key(m2), await key(m3)];
      const cfg = await createVaultSettings(input, { members, threshold: 2 });
      await send(cfg.built);
      const minted = await createVault({ ...input, protocol }, { config: cfg.config, members, threshold: 2 });
      await send(minted.built);
      const deployment = minted.deployment;

      // 3. Deposit 1000 ADA.
      await send(await depositToVault(input, deployment, 1000n * ADA));
      expect((await fetchVault(input, deployment)).lovelace).toBeGreaterThanOrEqual(1000n * ADA);

      // 4. Atomic payroll: 100 ADA streamed to the employee, signed by admin + m2.
      const now = await chainTime(provider);
      const payroll = await buildFundPayrollFromVaultTx(
        { ...input, deployment },
        {
          beneficiary: { kind: "key", hash: await key(employee) },
          amountLovelace: 100n * ADA,
          startTime: now,
          endTime: now + 40_000,
          recoveryTime: now + 80_000,
        },
        { signers: [members[0]!, members[1]!], ttlMs: TTL },
      );
      await payroll.built.sign({ signers: [admin] });
      expect(payroll.built.missing.length).toBeGreaterThan(0); // partial: m2 still owed
      await payroll.built.addWitnesses(await m2.signTx(payroll.built.partialTx, true, false));
      await payroll.built.submit();
      await waitForTx(provider, payroll.built.txHash);
      expect(payroll.fee).toBe(1_500_000n);

      // 4b. Atomic multi-recipient batch payroll: 3 employees funded in ONE tx, ONE M-of-N round, ONE fee.
      const batchNow = await chainTime(provider);
      const batch = await buildBatchFundPayrollFromVaultTx(
        { ...input, deployment },
        [
          {
            beneficiary: { kind: "key", hash: await key(employee) },
            amountLovelace: 30n * ADA,
            startTime: batchNow,
            endTime: batchNow + 60_000,
            recoveryTime: batchNow + 120_000,
          },
          {
            beneficiary: { kind: "key", hash: members[1]! },
            amountLovelace: 40n * ADA,
            startTime: batchNow,
            endTime: batchNow + 60_000,
            recoveryTime: batchNow + 120_000,
          },
          {
            beneficiary: { kind: "key", hash: members[2]! },
            amountLovelace: 50n * ADA,
            startTime: batchNow,
            endTime: batchNow + 60_000,
            recoveryTime: batchNow + 120_000,
          },
        ],
        { signers: [members[0]!, members[1]!], ttlMs: TTL },
      );
      expect(batch.recipientCount).toBe(3);
      expect(batch.totalPayoutLovelace).toBe(120n * ADA);
      expect(batch.fee).toBe(1_500_000n);
      await batch.built.sign({ signers: [admin] });
      expect(batch.built.missing.length).toBeGreaterThan(0);
      await batch.built.addWitnesses(await m2.signTx(batch.built.partialTx, true, false));
      await batch.built.submit();
      await waitForTx(provider, batch.built.txHash);
      expect((await findPayrolls(provider, 0, members[1]!)).length).toBeGreaterThanOrEqual(1);
      expect((await findPayrolls(provider, 0, members[2]!)).length).toBeGreaterThanOrEqual(1);

      // 5. Employee claims after the stream ends.
      await waitUntil(provider, now + 41_000);
      const empStreams = await findPayrolls(provider, 0, await key(employee));
      const stream = empStreams.find((s) => s.utxo.input.txHash === payroll.built.txHash);
      expect(stream).toBeDefined();
      await send(await buildClaimPayrollTx({ provider, wallet: employee, network }, stream!.utxo), employee);

      // 6. Atomic escrow fund (payer = admin), approved by the payer.
      const escrowTerms = {
        payee: await addr(contractor),
        arbiter: { kind: "key" as const, hash: await key(m3) },
        amountLovelace: 50n * ADA,
        deadline: now + 3_600_000,
        milestoneHash: "deadbeef",
      };
      const funded = await buildFundEscrowFromVaultTx({ ...input, deployment }, escrowTerms, {
        signers: [members[0]!, members[1]!],
        ttlMs: TTL,
      });
      await funded.built.sign({ signers: [admin, m2] });
      await funded.built.submit();
      await waitForTx(provider, funded.built.txHash);
      const escrowUtxo = await escrowFrom(provider, protocol, funded.built.txHash);
      await send(await buildApproveEscrowTx({ ...input, protocol }, escrowUtxo, { approver: "payer" }));
      expect(await balance(provider, await addr(contractor))).toBe(50n * ADA - 1_500_000n);
      // Fees: payroll + batch payroll + escrow fund (vault) + escrow approval.
      expect(await balance(provider, await addr(collector))).toBe(4n * 1_500_000n);

      // 6b. Agentic Smart Account (AI Agent Card 1-of-1, L1-safe inline profile ~13.8KB < 16KB).
      const agentKey = await key(agent);
      const agentAddr = await addr(agent);
      const vendorAddr = await addr(vendor);
      const attackerAddr = await addr(attacker);
      const agentRules = buildInlineAiAgentCardRules({
        maxPerTxLovelace: 25_000_000,
        allowedVendors: [vendorAddr, agentAddr],
      });
      const agentCfg = await createVaultSettings(input, { members: [agentKey], threshold: 1 });
      await send(agentCfg.built);
      const agentCard = await createVault(
        { ...input, protocol },
        { config: agentCfg.config, members: [agentKey], threshold: 1, rules: agentRules },
      );
      await send(agentCard.built);
      await send(await depositToVault(input, agentCard.deployment, 100n * ADA));

      // Approved vendor within 25 ADA cap -> succeeds on-chain with 1-of-1 agent signature!
      const agentInput = { provider, wallet: agent, network, deployment: agentCard.deployment };
      const okAgentSpend = await buildVaultSpendTx(
        agentInput,
        { address: vendorAddr, lovelace: 10n * ADA },
        { signers: [agentKey], ttlMs: TTL },
      );
      await send(okAgentSpend.built, agent);
      expect(await balance(provider, vendorAddr)).toBe(10n * ADA);

      // Exceeding per-tx cap (30 ADA > 25 ADA) -> rejected!
      await expect(
        buildVaultSpendTx(
          agentInput,
          { address: vendorAddr, lovelace: 30n * ADA },
          { signers: [agentKey], ttlMs: TTL },
        ),
      ).rejects.toThrow(/limit/i);

      // Attempting to pay unapproved attacker -> rejected on-chain by Plutus full_recipient_allow_list!
      await expect(
        buildVaultSpendTx(
          agentInput,
          { address: attackerAddr, lovelace: 5n * ADA },
          { signers: [agentKey], ttlMs: TTL },
        ),
      ).rejects.toThrow();

      // 6c. CIP-33 (T-11.1): all 5 guardrails + protocol_fee_guard in ONE vault. Inline it is ~20 KB
      // (> 16 KB max tx); with the scripts published as reference scripts, mint and spend both fit.
      const fullRules = buildAiAgentCardRules({
        maxPerTxLovelace: 25_000_000,
        periodBudgetLovelace: 60_000_000,
        periodMs: 86_400_000,
        cooldownMs: 60_000,
        allowedVendors: [vendorAddr, agentAddr],
        maxNetworkFeeLovelace: 5_000_000,
      });
      const agentAsAdmin = { provider, wallet: agent, network };
      // The seed must survive the publishing txs, so the payer needs a second UTxO.
      await provider.addressTopup(agentAddr, "1000");
      for (let i = 0; i < 60 && (await provider.fetchAddressUTxOs(agentAddr)).length < 2; i++) {
        await new Promise((r) => setTimeout(r, 1000));
      }
      const fullCfg = await createVaultSettings(agentAsAdmin, { members: [agentKey], threshold: 1 });
      await send(fullCfg.built, agent);
      const fullPrepared = await prepareVaultDeployment(
        { ...agentAsAdmin, protocol },
        { config: fullCfg.config, members: [agentKey], threshold: 1, rules: fullRules },
      );
      await expect(
        createVault({ ...agentAsAdmin, protocol }, { config: fullCfg.config, members: [agentKey], threshold: 1, rules: fullRules }),
      ).rejects.toThrow(/16,384/); // the inline path still refuses 5 rules
      let refs: RefScriptRefs = {};
      for (let remaining = 1; remaining > 0; ) {
        const pub = await buildPublishVaultRefScriptsTx(agentAsAdmin, fullPrepared, refs);
        await send(pub.built, agent);
        ({ refs, remaining } = pub);
      }
      expect(Object.keys(refs)).toHaveLength(7); // wallet + 5 rules + fee guard
      const fullCard = await createVault(
        { ...agentAsAdmin, protocol },
        { config: fullCfg.config, members: [agentKey], threshold: 1, deployment: { ...fullPrepared, refScripts: refs } },
      );
      expect(fullCard.built.tx.length / 2).toBeLessThan(16_384);
      await send(fullCard.built, agent);
      await send(await depositToVault(agentAsAdmin, fullCard.deployment, 100n * ADA), agent);

      const fullInput = { ...agentAsAdmin, deployment: fullCard.deployment };
      const vendorBefore = await balance(provider, vendorAddr);
      const fullSpend = await buildVaultSpendTx(
        fullInput,
        { address: vendorAddr, lovelace: 10n * ADA },
        { signers: [agentKey], ttlMs: TTL },
      );
      expect(fullSpend.built.tx.length / 2).toBeLessThan(16_384);
      await send(fullSpend.built, agent);
      expect(await balance(provider, vendorAddr)).toBe(vendorBefore + 10n * ADA);
      const fullState = (await fetchVault(agentAsAdmin, fullCard.deployment)).state;
      expect(fullState.window?.lastUpper).toBeGreaterThan(0); // stateful rules advanced on chain
      expect(fullState.period?.accSpend).toBeGreaterThan(0);
      // Off-chain pre-flight still blocks what the on-chain rules would reject.
      await expect(
        buildVaultSpendTx(fullInput, { address: vendorAddr, lovelace: 30n * ADA }, { signers: [agentKey], ttlMs: TTL }),
      ).rejects.toThrow(/limit/i);

      // 7. Pause, then refund a wallet-funded escrow after its deadline.
      const settings = new ProtocolSettings({ ...input, deployment: launched.deployment });
      const deadline = (await chainTime(provider)) + 20_000;
      const lockTx = await send(
        await buildLockEscrowTx(
          { ...input, protocol },
          { ...escrowTerms, payer: { kind: "key", hash: members[0]! }, deadline, amountLovelace: 10n * ADA },
        ),
      );
      const proposal = await settings.propose({ paused: true });
      await send(proposal.built);
      await waitUntil(provider, proposal.applyAfter);
      await send(await settings.apply());
      expect((await settings.read()).current.paused).toBe(true);
      await waitUntil(provider, deadline + 1_000);
      await send(await buildRefundEscrowTx({ ...input, protocol }, await escrowFrom(provider, protocol, lockTx)));
    },
    15 * 60_000,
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

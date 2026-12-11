import type { BrowserWallet } from "@meshsdk/core";
import { cardanoscanAddressUrl, cardanoscanTxUrl } from "../config";
import type { AuditResponse } from "./api";
import { computeVestedPreview, formatAdaCompact } from "./citaxProtocol";

export interface Cip8Attestation {
  signerAddress: string;
  payloadHash: string;
  signature: string;
  key: string;
  signedAt: string;
}

export interface CatalystPoaReport {
  schema: "citax-catalyst-poa/v1";
  generatedAt: string;
  vault: {
    id: string;
    name: string;
    kind: string;
    network: string;
    walletAddress: string;
    walletPolicy: string;
    settingsPolicy: string;
    threshold: number;
    membersCount: number;
    explorerUrl: string;
  };
  guardrails: {
    protocolFeeBps: number;
    perTxLimitAda: number | null;
    periodLimitAda: number | null;
    cooldownMinutes: number | null;
    allowListCount: number;
  };
  summary: {
    totalPayrollAda: string;
    totalEscrowAda: string;
    activeStreams: number;
    activeEscrows: number;
    submittedProposals: number;
  };
  streams: Array<{
    beneficiary: string;
    totalAda: string;
    vestedPct: number;
    status: string;
    txHash: string;
    explorerUrl: string;
  }>;
  escrows: Array<{
    title: string;
    payee: string;
    amountAda: string;
    milestoneHash: string;
    status: string;
    lockTxUrl: string;
    settleTxUrl: string | null;
  }>;
  proposals: Array<{
    description: string;
    amountAda: string;
    signatures: string;
    status: string;
    txUrl: string | null;
  }>;
}

export function buildCatalystPoaReport(audit: AuditResponse): CatalystPoaReport {
  const { vault, summary, proposals, streams, escrows } = audit;
  return {
    schema: "citax-catalyst-poa/v1",
    generatedAt: new Date().toISOString(),
    vault: {
      id: vault.id,
      name: vault.name,
      kind: vault.kind,
      network: vault.network,
      walletAddress: vault.wallet_address,
      walletPolicy: vault.wallet_policy,
      settingsPolicy: vault.settings_policy,
      threshold: vault.threshold,
      membersCount: vault.members.length,
      explorerUrl: cardanoscanAddressUrl(vault.wallet_address),
    },
    guardrails: {
      protocolFeeBps: vault.rules.protocol_fee_bps ?? 50,
      perTxLimitAda: vault.rules.per_tx_limit_lovelace
        ? Math.round(vault.rules.per_tx_limit_lovelace / 1_000_000)
        : null,
      periodLimitAda: vault.rules.period_limit_lovelace
        ? Math.round(vault.rules.period_limit_lovelace / 1_000_000)
        : null,
      cooldownMinutes: vault.rules.cooldown_ms
        ? Math.round(vault.rules.cooldown_ms / 60_000)
        : null,
      allowListCount: vault.rules.allow_list?.length ?? 0,
    },
    summary: {
      totalPayrollAda: formatAdaCompact(summary.total_payroll_lovelace),
      totalEscrowAda: formatAdaCompact(summary.total_escrow_lovelace),
      activeStreams: summary.active_streams,
      activeEscrows: summary.active_escrows,
      submittedProposals: summary.submitted_proposals,
    },
    streams: streams.map((s) => ({
      beneficiary: s.beneficiary_alias,
      totalAda: formatAdaCompact(s.total_lovelace),
      vestedPct: Number(computeVestedPreview(s).progressPct.toFixed(1)),
      status: s.status,
      txHash: s.tx_hash,
      explorerUrl: cardanoscanTxUrl(s.tx_hash),
    })),
    escrows: escrows.map((e) => ({
      title: e.title,
      payee: e.payee_alias,
      amountAda: formatAdaCompact(e.amount_lovelace),
      milestoneHash: e.milestone_hash,
      status: e.status,
      lockTxUrl: cardanoscanTxUrl(e.tx_hash),
      settleTxUrl: e.settle_tx_hash ? cardanoscanTxUrl(e.settle_tx_hash) : null,
    })),
    proposals: proposals.map((p) => ({
      description: p.description,
      amountAda: formatAdaCompact(p.amount_lovelace),
      signatures: `${p.signed_by.length}/${p.threshold}`,
      status: p.status,
      txUrl: p.tx_hash ? cardanoscanTxUrl(p.tx_hash) : null,
    })),
  };
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function utf8ToHex(str: string): string {
  return Array.from(new TextEncoder().encode(str))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function signPoaHashWithCip8(
  wallet: BrowserWallet,
  address: string,
  payloadHash: string,
): Promise<Cip8Attestation> {
  const payloadHex = utf8ToHex(`citax-catalyst-poa:${payloadHash}`);
  const signed = await wallet.signData(payloadHex, address);
  return {
    signerAddress: address,
    payloadHash,
    signature: signed.signature,
    key: signed.key,
    signedAt: new Date().toISOString(),
  };
}

export function formatCatalystPoaMarkdown(
  report: CatalystPoaReport,
  payloadHash: string,
  attestation?: Cip8Attestation | null,
): string {
  const lines: string[] = [
    `# Project Catalyst — Proof of Achievement (PoA)`,
    ``,
    `> Generated automatically by **Citax Vault** (non-custodial on-chain treasury proof).`,
    ``,
    `- **Treasury:** ${report.vault.name} (\`${report.vault.id}\`)`,
    `- **Network:** \`${report.vault.network}\``,
    `- **Governance:** ${report.vault.threshold}-of-${report.vault.membersCount} multisig`,
    `- **Vault Address:** [\`${report.vault.walletAddress}\`](${report.vault.explorerUrl})`,
    `- **Wallet NFT Policy:** \`${report.vault.walletPolicy}\``,
    `- **Settings NFT Policy:** \`${report.vault.settingsPolicy}\``,
    `- **Report SHA-256:** \`${payloadHash}\``,
    `- **Generated At:** ${report.generatedAt}`,
    ``,
    `## Active On-Chain Guardrails (\`withdraw-0\`)`,
    `- Protocol fee: \`${report.guardrails.protocolFeeBps / 100}%\` (min 1.5 ADA, hard cap 5%)`,
    `- Per-tx cap: ${report.guardrails.perTxLimitAda ? `${report.guardrails.perTxLimitAda} ADA` : "Multisig quorum"}`,
    `- Allowlist recipients: ${report.guardrails.allowListCount}`,
    ``,
    `## Summary`,
    `- **Committed Payroll (Linear Vesting):** ${report.summary.totalPayrollAda} (${report.summary.activeStreams} active)`,
    `- **Milestone Escrows:** ${report.summary.totalEscrowAda} (${report.summary.activeEscrows} locked)`,
    `- **Submitted Multisig Proposals:** ${report.summary.submittedProposals}`,
    ``,
    `## On-Chain Evidence`,
  ];

  if (report.escrows.length > 0) {
    lines.push(``, `### Milestone Escrows`);
    for (const e of report.escrows) {
      const settle = e.settleTxUrl ? ` · [Settlement Tx](${e.settleTxUrl})` : "";
      lines.push(
        `- **${e.title}** (${e.amountAda}, \`${e.status}\`) — Payee: ${e.payee} · Hash: \`${e.milestoneHash}\` · [Lock Tx](${e.lockTxUrl})${settle}`,
      );
    }
  }

  if (report.streams.length > 0) {
    lines.push(``, `### Linear Vesting Payroll Streams`);
    for (const s of report.streams) {
      lines.push(
        `- **${s.beneficiary}** (${s.totalAda}, ${s.vestedPct}% vested, \`${s.status}\`) · [Tx](${s.explorerUrl})`,
      );
    }
  }

  if (report.proposals.length > 0) {
    lines.push(``, `### Multisig Proposals`);
    for (const p of report.proposals) {
      const txLink = p.txUrl ? ` · [Tx](${p.txUrl})` : "";
      lines.push(`- **${p.description}** (${p.amountAda}, ${p.signatures} sigs, \`${p.status}\`)${txLink}`);
    }
  }

  if (attestation) {
    lines.push(
      ``,
      `## CIP-8 Cryptographic Attestation`,
      `- **Signer:** \`${attestation.signerAddress}\``,
      `- **Signed At:** ${attestation.signedAt}`,
      `- **Payload SHA-256:** \`${attestation.payloadHash}\``,
      `- **COSE Signature:** \`${attestation.signature.slice(0, 48)}…\``,
      `- **COSE Key:** \`${attestation.key.slice(0, 48)}…\``,
    );
  }

  return `${lines.join("\n")}\n`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

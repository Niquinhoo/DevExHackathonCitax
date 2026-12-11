import { cardanoscanTxUrl } from "../config";
import type { MilestoneEscrow, PayrollStream, Proposal, Vault } from "./api";
import { computeProtocolFee } from "./citaxProtocol";

const CSV_HEADERS = [
  "Date_UTC",
  "Vault_ID",
  "Vault_Name",
  "Network",
  "Category",
  "Item_ID",
  "Description_Or_Beneficiary",
  "Counterparty_Address",
  "Amount_ADA",
  "Protocol_Fee_ADA",
  "Status",
  "Tx_Hash",
  "Cardanoscan_URL",
] as const;

function sanitizeCsvFormula(raw: string): string {
  // Neutralize Excel/Sheets formula injection while preserving plain numeric strings.
  if (/^[=+\-@\t\r]/.test(raw) && !/^-\d+(\.\d+)?$/.test(raw)) {
    return `'${raw}`;
  }
  return raw;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const safe = sanitizeCsvFormula(String(value ?? ""));
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function lovelaceToAdaFixed(lovelace: number): string {
  return (lovelace / 1_000_000).toFixed(6);
}

function isRealTxHash(hash: string | null | undefined): hash is string {
  return typeof hash === "string" && /^[0-9a-fA-F]{64}$/.test(hash);
}

export function buildTreasuryAccountingCsv(
  vault: Vault,
  proposals: readonly Proposal[],
  streams: readonly PayrollStream[],
  escrows: readonly MilestoneEscrow[],
): string {
  const feeBps = vault.rules.protocol_fee_bps ?? 50;
  const rows: Array<{ ts: number; cells: Array<string | number> }> = [];

  for (const p of proposals) {
    const hash = p.tx_hash ?? "";
    rows.push({
      ts: p.created_at_ms,
      cells: [
        new Date(p.created_at_ms).toISOString(),
        vault.id,
        vault.name,
        vault.network,
        `proposal_${p.kind}`,
        p.id,
        p.description,
        p.recipient,
        lovelaceToAdaFixed(p.amount_lovelace),
        lovelaceToAdaFixed(p.fee_lovelace),
        `${p.status} (${p.signed_by.length}/${p.threshold})`,
        hash,
        isRealTxHash(hash) ? cardanoscanTxUrl(hash) : "",
      ],
    });
  }

  for (const s of streams) {
    const hash = s.tx_hash ?? "";
    const estFee = Number(computeProtocolFee(BigInt(Math.max(0, Math.round(s.total_lovelace))), feeBps));
    rows.push({
      ts: s.created_at_ms,
      cells: [
        new Date(s.created_at_ms).toISOString(),
        vault.id,
        vault.name,
        vault.network,
        "payroll_vesting",
        s.id,
        `${s.beneficiary_alias} (vesting ${new Date(s.start_time_ms).toISOString().slice(0, 10)} -> ${new Date(s.end_time_ms).toISOString().slice(0, 10)})`,
        s.beneficiary_address,
        lovelaceToAdaFixed(s.total_lovelace),
        lovelaceToAdaFixed(estFee),
        s.status,
        hash,
        isRealTxHash(hash) ? cardanoscanTxUrl(hash) : "",
      ],
    });
  }

  for (const e of escrows) {
    const hash = e.settle_tx_hash ?? e.tx_hash ?? "";
    const feeLovelace =
      e.status === "refunded"
        ? 0
        : Number(computeProtocolFee(BigInt(Math.max(0, Math.round(e.amount_lovelace))), feeBps));
    rows.push({
      ts: e.created_at_ms,
      cells: [
        new Date(e.created_at_ms).toISOString(),
        vault.id,
        vault.name,
        vault.network,
        "milestone_escrow",
        e.id,
        `${e.title} · ${e.payee_alias}`,
        e.payee_address,
        lovelaceToAdaFixed(e.amount_lovelace),
        lovelaceToAdaFixed(feeLovelace),
        e.status,
        hash,
        isRealTxHash(hash) ? cardanoscanTxUrl(hash) : "",
      ],
    });
  }

  rows.sort((a, b) => b.ts - a.ts);

  const lines = [
    CSV_HEADERS.join(","),
    ...rows.map((r) => r.cells.map((c) => escapeCsvCell(c)).join(",")),
  ];
  // UTF-8 BOM ensures Excel opens accented Spanish descriptions cleanly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function downloadCsv(filename: string, csvContent: string): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = safeName.endsWith(".csv") ? safeName : `${safeName}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export interface KnownAddressEntry {
  label: string;
  address: string;
}

export interface AddressPoisoningWarning {
  matchedLabel: string;
  matchedAddress: string;
  sharedPrefix: number;
  sharedSuffix: number;
  reason: "lookalike_affix" | "near_duplicate";
}

function commonPrefixLen(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a[i] === b[i]) i++;
  return i;
}

function commonSuffixLen(a: string, b: string): number {
  const max = Math.min(a.length, b.length);
  let i = 0;
  while (i < max && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/**
 * Detects classic address-poisoning attacks (vanity lookalikes sharing the same
 * Cardano Bech32 prefix + suffix while differing in the middle) as well as
 * 1–3 char single-character swaps against known vault/allowlisted addresses.
 */
export function detectAddressPoisoning(
  candidate: string,
  knownAddresses: ReadonlyArray<KnownAddressEntry>,
): AddressPoisoningWarning | null {
  const trimmed = candidate.trim();
  if (trimmed.length < 24 || !trimmed.startsWith("addr")) return null;

  for (const entry of knownAddresses) {
    const known = entry.address.trim();
    if (!known || known.length < 24) continue;
    if (trimmed === known) return null; // Exact match with a trusted address is safe.
  }

  for (const entry of knownAddresses) {
    const known = entry.address.trim();
    if (!known || known.length < 24) continue;

    const sharedPrefix = commonPrefixLen(trimmed, known);
    const sharedSuffix = commonSuffixLen(trimmed, known);

    // Cardano Bech32 prefixes share "addr_test1q" (11 chars) or "addr1q" (6 chars);
    // require >= 3 chars beyond the network/header prefix AND >= 4 trailing chars.
    const minPrefix = trimmed.startsWith("addr_test1") ? 14 : 10;
    if (sharedPrefix >= minPrefix && sharedSuffix >= 4) {
      return {
        matchedLabel: entry.label,
        matchedAddress: known,
        sharedPrefix,
        sharedSuffix,
        reason: "lookalike_affix",
      };
    }

    // Also catch near-duplicates (e.g., typo or middle-char substitution on same-length address).
    if (trimmed.length === known.length) {
      let diffs = 0;
      for (let i = 0; i < trimmed.length; i++) {
        if (trimmed[i] !== known[i]) diffs++;
      }
      if (diffs > 0 && diffs <= 4) {
        return {
          matchedLabel: entry.label,
          matchedAddress: known,
          sharedPrefix,
          sharedSuffix,
          reason: "near_duplicate",
        };
      }
    }
  }

  return null;
}

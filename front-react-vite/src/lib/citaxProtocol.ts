import type {
  MilestoneEscrow,
  PayrollStream,
  Proposal,
  Vault,
  VaultKind,
  VaultRules,
} from "./api";

/**
 * Pure Citax Vault protocol math, presets, Pre-Flight withdraw-0 policy simulator,
 * and deterministic demo/adapter helpers aligned 1-to-1 with `spec/citax-vault.md`
 * and `citax-offchain-api` (T-2.2).
 */

export const DEFAULT_PROTOCOL_FEE_BPS = 50; // 0.50%
export const DEFAULT_MIN_FEE_LOVELACE = 1_500_000n; // 1.5 ADA min-UTxO floor for inline FeeTag datum
export const MAX_PROTOCOL_FEE_BPS = 500; // Hard on-chain cap (5.00%)

export interface VaultPreset {
  id: "startup-treasury" | "catalyst-milestone" | "employee-smart-card";
  kicker: string;
  name: string;
  tagline: string;
  kind: VaultKind;
  defaultThreshold: number;
  defaultMembers: Array<{ alias: string; role: string }>;
  rules: VaultRules;
  activeScripts: string[];
}

export const VAULT_PRESETS: VaultPreset[] = [
  {
    id: "startup-treasury",
    kicker: "Dominio 3 · Multisig & Treasury",
    name: "Startup Treasury (2-de-3)",
    tagline:
      "Bóveda compartida M-de-N con firmas parciales coordinadas, tope de fee y protocolo fee guard on-chain.",
    kind: "treasury",
    defaultThreshold: 2,
    defaultMembers: [
      { alias: "Founder 1 (Admin)", role: "founder" },
      { alias: "Founder 2", role: "founder" },
      { alias: "CFO / Advisor", role: "signer" },
    ],
    rules: {
      per_tx_limit_lovelace: 25_000_000_000, // 25,000 ADA
      fee_cap_lovelace: 2_500_000, // 2.5 ADA tx fee cap
      protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
      allow_list: [],
    },
    activeScripts: ["smart_wallet", "fee_cap", "protocol_fee_guard"],
  },
  {
    id: "catalyst-milestone",
    kicker: "Dominio 3 · Catalyst Proof-of-Treasury",
    name: "Catalyst Milestone Vault",
    tagline:
      "Tesorería 2-de-3 optimizada para equipos financiados por Catalyst: nómina lineal Vesting + escrows auditables.",
    kind: "treasury",
    defaultThreshold: 2,
    defaultMembers: [
      { alias: "Lead Dev", role: "founder" },
      { alias: "Operations", role: "founder" },
      { alias: "Community Arbiter", role: "arbiter" },
    ],
    rules: {
      per_tx_limit_lovelace: 15_000_000_000, // 15,000 ADA
      period_limit_lovelace: 40_000_000_000, // 40,000 ADA / 30d
      period_ms: 30 * 24 * 60 * 60 * 1000,
      fee_cap_lovelace: 2_500_000,
      protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
      allow_list: [],
    },
    activeScripts: [
      "smart_wallet",
      "lovelace_spending_limit",
      "lovelace_spending_period_limit",
      "protocol_fee_guard",
      "vesting",
      "milestone_escrow",
    ],
  },
  {
    id: "employee-smart-card",
    kicker: "Dominio 4 · Business Smart Account",
    name: "Employee / AI Agent Card (1-de-1)",
    tagline:
      "Cuenta operativa delegada: el operador gasta con 1 firma bajo límites inviolables impuestos on-chain por el admin.",
    kind: "smart_account",
    defaultThreshold: 1,
    defaultMembers: [{ alias: "Operador / Agente", role: "operator" }],
    rules: {
      per_tx_limit_lovelace: 150_000_000, // 150 ADA por tx
      period_limit_lovelace: 500_000_000, // 500 ADA por semana
      period_ms: 7 * 24 * 60 * 60 * 1000,
      cooldown_ms: 60 * 60 * 1000, // 1 hora entre pagos
      fee_cap_lovelace: 1_500_000,
      protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
      allow_list: [],
    },
    activeScripts: [
      "smart_wallet",
      "lovelace_spending_limit",
      "lovelace_spending_period_limit",
      "spending_window",
      "full_recipient_allow_list",
      "fee_cap",
      "protocol_fee_guard",
    ],
  },
];

/**
 * Exact mirror of `on-chain/lib/protocol_settings.ak::compute_fee`.
 */
export function computeProtocolFee(
  netOutflowLovelace: bigint,
  feeBps: number = DEFAULT_PROTOCOL_FEE_BPS,
  minFeeLovelace: bigint = DEFAULT_MIN_FEE_LOVELACE
): bigint {
  if (feeBps <= 0 || netOutflowLovelace <= 0n) return 0n;
  const clampedBps = BigInt(Math.min(feeBps, MAX_PROTOCOL_FEE_BPS));
  const raw = (netOutflowLovelace * clampedBps) / 10_000n;
  return raw > minFeeLovelace ? raw : minFeeLovelace;
}

/**
 * Exact mirror of `off-chain/src/payroll.ts::computeVestedPreview`.
 */
export function computeVestedPreview(
  stream: Pick<PayrollStream, "total_lovelace" | "start_time_ms" | "end_time_ms">,
  nowMs: number = Date.now()
): {
  vestedLovelace: bigint;
  remainingLovelace: bigint;
  progressPct: number;
} {
  const total = BigInt(stream.total_lovelace);
  if (nowMs <= stream.start_time_ms) {
    return { vestedLovelace: 0n, remainingLovelace: total, progressPct: 0 };
  }
  if (nowMs >= stream.end_time_ms || stream.end_time_ms <= stream.start_time_ms) {
    return { vestedLovelace: total, remainingLovelace: 0n, progressPct: 100 };
  }
  const elapsed = BigInt(nowMs - stream.start_time_ms);
  const duration = BigInt(stream.end_time_ms - stream.start_time_ms);
  const vested = (total * elapsed) / duration;
  const pct = Math.min(100, Math.max(0, Number((elapsed * 10000n) / duration) / 100));
  return {
    vestedLovelace: vested,
    remainingLovelace: total - vested,
    progressPct: pct,
  };
}

export interface PreFlightInput {
  amountAda: number;
  recipient: string;
  spentInCurrentPeriodAda: number;
  minutesSinceLastSpend: number;
  estimatedTxFeeAda: number;
  protocolPaused: boolean;
  vaultBalanceAda: number;
}

export interface PreFlightCheck {
  rule: string;
  script: string;
  passed: boolean;
  detail: string;
}

export interface PreFlightReport {
  allPassed: boolean;
  amountLovelace: bigint;
  protocolFeeLovelace: bigint;
  totalVaultOutflowLovelace: bigint;
  checks: PreFlightCheck[];
}

/**
 * Pre-Flight Policy Simulator (Innovación 2):
 * Evaluates every active ContractsLibrary withdraw-0 guardrail + protocol_fee_guard
 * in the client BEFORE invoking CIP-30 wallet signing.
 */
export function simulatePreFlight(vault: Vault, input: PreFlightInput): PreFlightReport {
  const amountLovelace = BigInt(Math.max(0, Math.round(input.amountAda * 1_000_000)));
  const feeBps = vault.rules.protocol_fee_bps ?? DEFAULT_PROTOCOL_FEE_BPS;
  const protocolFeeLovelace = computeProtocolFee(amountLovelace, feeBps);
  const totalVaultOutflowLovelace = amountLovelace + protocolFeeLovelace;
  const balanceLovelace = BigInt(Math.max(0, Math.round(input.vaultBalanceAda * 1_000_000)));

  const checks: PreFlightCheck[] = [];

  // 1. Protocol pause guard
  checks.push({
    rule: "Estado del Protocolo",
    script: "protocol_fee_guard",
    passed: !input.protocolPaused,
    detail: input.protocolPaused
      ? "ProtocolSettings.pause_protocol = True. Los gastos desde bóveda están pausados."
      : `Protocolo activo · fee ${feeBps / 100}% (mín. 1.50 ADA con FeeTag anti-double-satisfaction).`,
  });

  // 2. Balance sufficiency (+ 2 ADA minUTxO continuation reserve)
  const minContinuation = 2_000_000n;
  const hasFunds =
    amountLovelace > 0n && balanceLovelace >= totalVaultOutflowLovelace + minContinuation;
  checks.push({
    rule: "Liquidez + reserva min-UTxO (2 ADA)",
    script: "smart_wallet",
    passed: hasFunds,
    detail:
      amountLovelace <= 0n
        ? "Ingresá un monto mayor a 0 ADA."
        : hasFunds
          ? `Saldo suficiente (${input.vaultBalanceAda.toFixed(2)} ADA) para cubrir salida + fee + continuación.`
          : `Faltan ${(
              Number(totalVaultOutflowLovelace + minContinuation - balanceLovelace) / 1_000_000
            ).toFixed(2)} ADA en la bóveda.`,
  });

  // 3. Per-tx spending limit
  if (vault.rules.per_tx_limit_lovelace != null && vault.rules.per_tx_limit_lovelace > 0) {
    const limit = BigInt(vault.rules.per_tx_limit_lovelace);
    const ok = totalVaultOutflowLovelace <= limit;
    checks.push({
      rule: "Límite por transacción",
      script: "lovelace_spending_limit",
      passed: ok,
      detail: ok
        ? `Dentro del tope de ${(Number(limit) / 1_000_000).toLocaleString("en-US")} ADA por tx.`
        : `Excede el tope por tx en ${(
            Number(totalVaultOutflowLovelace - limit) / 1_000_000
          ).toFixed(2)} ADA.`,
    });
  }

  // 4. Rolling period limit
  if (vault.rules.period_limit_lovelace != null && vault.rules.period_limit_lovelace > 0) {
    const periodLimit = BigInt(vault.rules.period_limit_lovelace);
    const spentSoFar = BigInt(Math.max(0, Math.round(input.spentInCurrentPeriodAda * 1_000_000)));
    const projected = spentSoFar + totalVaultOutflowLovelace;
    const ok = projected <= periodLimit;
    checks.push({
      rule: "Límite acumulado por período",
      script: "lovelace_spending_period_limit",
      passed: ok,
      detail: ok
        ? `Acumulado proyectado ${(Number(projected) / 1_000_000).toFixed(2)} / ${(
            Number(periodLimit) / 1_000_000
          ).toFixed(2)} ADA.`
        : `Excede el límite del período en ${(
            Number(projected - periodLimit) / 1_000_000
          ).toFixed(2)} ADA.`,
    });
  }

  // 5. Cooldown / spending window
  if (vault.rules.cooldown_ms != null && vault.rules.cooldown_ms > 0) {
    const requiredMin = Math.ceil(vault.rules.cooldown_ms / 60_000);
    const ok = input.minutesSinceLastSpend >= requiredMin;
    checks.push({
      rule: "Ventana de enfriamiento (cooldown)",
      script: "spending_window",
      passed: ok,
      detail: ok
        ? `Pasaron ${input.minutesSinceLastSpend} min (mínimo requerido: ${requiredMin} min).`
        : `Faltan ${requiredMin - input.minutesSinceLastSpend} min para habilitar el próximo gasto.`,
    });
  }

  // 6. Recipient allow-list
  const allowList = (vault.rules.allow_list ?? []).filter(Boolean);
  if (allowList.length > 0) {
    const cleanRecipient = input.recipient.trim();
    const ok = cleanRecipient.length > 0 && allowList.includes(cleanRecipient);
    checks.push({
      rule: "Lista blanca de destinatarios",
      script: "full_recipient_allow_list",
      passed: ok,
      detail: ok
        ? "Destinatario autorizado en la allowlist on-chain."
        : "La dirección destino no figura en la allowlist configurada por el admin.",
    });
  }

  // 7. Network fee cap
  if (vault.rules.fee_cap_lovelace != null && vault.rules.fee_cap_lovelace > 0) {
    const feeCap = BigInt(vault.rules.fee_cap_lovelace);
    const txFee = BigInt(Math.max(0, Math.round(input.estimatedTxFeeAda * 1_000_000)));
    const ok = txFee <= feeCap;
    checks.push({
      rule: "Tope de comisión de red",
      script: "fee_cap",
      passed: ok,
      detail: ok
        ? `Fee estimada ${(Number(txFee) / 1_000_000).toFixed(2)} ADA <= tope ${(
            Number(feeCap) / 1_000_000
          ).toFixed(2)} ADA.`
        : `Fee de red supera el tope de ${(Number(feeCap) / 1_000_000).toFixed(2)} ADA.`,
    });
  }

  return {
    allPassed: checks.every((c) => c.passed),
    amountLovelace,
    protocolFeeLovelace,
    totalVaultOutflowLovelace,
    checks,
  };
}

export function formatAdaCompact(lovelace: number | bigint): string {
  const n = typeof lovelace === "bigint" ? Number(lovelace) : lovelace;
  return `${(n / 1_000_000).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ADA`;
}

export function shortHash(hex: string, head = 10, tail = 6): string {
  if (!hex || hex.length <= head + tail + 3) return hex;
  return `${hex.slice(0, head)}...${hex.slice(-tail)}`;
}

export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Deterministic preview fixtures used ONLY when `api-rust` is unreachable or empty,
 * so anyone opening the frontend can test every workflow immediately.
 */
export function buildDemoFixtures(): {
  vaults: Vault[];
  proposals: Proposal[];
  streams: PayrollStream[];
  escrows: MilestoneEscrow[];
} {
  const now = Date.now();
  const hour = 3_600_000;
  const day = 24 * hour;

  const vaults: Vault[] = [
    {
      id: "vault-citax-catalyst",
      name: "Citax Catalyst Treasury",
      kind: "treasury",
      network: "preprod",
      wallet_address: "addr_test1wqcitaxmainvault9f8e7d6c5b4a3210catalysttreasury",
      wallet_policy: "7f4e91c8a2d530b11c0a9d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c",
      wallet_token_name: "63697461782d7472656173757279",
      settings_policy: "1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5",
      admin_key_hash: "aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff",
      threshold: 2,
      members: [
        { alias: "Mati (Lead)", key_hash: "aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff", role: "founder" },
        { alias: "Valen (On-Chain)", key_hash: "bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff0011", role: "founder" },
        { alias: "Nico (Off-Chain)", key_hash: "cc33dd44ee55ff6600112233445566778899aabbccddeeff00112233", role: "founder" },
      ],
      rules: {
        per_tx_limit_lovelace: 15_000_000_000,
        period_limit_lovelace: 40_000_000_000,
        period_ms: 30 * day,
        fee_cap_lovelace: 2_500_000,
        protocol_fee_bps: 50,
        allow_list: [],
      },
      tx_hash: "4b8f19c2e3d4a5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c",
      created_at_ms: now - 3 * day,
    },
    {
      id: "vault-citax-ops-card",
      name: "Operating Smart Card — DevOps",
      kind: "smart_account",
      network: "preprod",
      wallet_address: "addr_test1wqcitaxsmartcard1a2b3c4d5e6f7890operatingaccount",
      wallet_policy: "9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f",
      wallet_token_name: "6f70732d63617264",
      settings_policy: "2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f708192a3b4c5d6",
      admin_key_hash: "aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff",
      threshold: 1,
      members: [
        { alias: "Operador Cloud / AI", key_hash: "dd44ee55ff6600112233445566778899aabbccddeeff001122334455", role: "operator" },
      ],
      rules: {
        per_tx_limit_lovelace: 150_000_000,
        period_limit_lovelace: 500_000_000,
        period_ms: 7 * day,
        cooldown_ms: hour,
        fee_cap_lovelace: 1_500_000,
        protocol_fee_bps: 50,
        allow_list: [
          "addr_test1qzdemetercloudbilling998877665544332211",
          "addr_test1qzcontractoralice11223344556677889900",
        ],
      },
      tx_hash: "9a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5",
      created_at_ms: now - 2 * day,
    },
  ];

  const proposals: Proposal[] = [
    {
      id: "prop-demo-1",
      vault_id: "vault-citax-catalyst",
      kind: "payroll",
      description: "Lote atómico Nómina Diciembre: 2 streams Vesting (30d) + 1 Hito Auditoría",
      recipient: "addr_test1qzvestingscriptaddress000011112222",
      amount_lovelace: 3_600_000_000,
      fee_lovelace: 18_000_000,
      tx_cbor: "84a400818258204b8f19c2e3d4a5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c000182a200581d60",
      tx_hash: null,
      threshold: 2,
      signed_by: ["aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff"],
      created_by: "Mati (Lead)",
      expires_at_ms: now + 25 * 60_000,
      status: "pending",
      created_at_ms: now - 5 * 60_000,
      updated_at_ms: now - 5 * 60_000,
    },
    {
      id: "prop-demo-2",
      vault_id: "vault-citax-catalyst",
      kind: "escrow",
      description: "Fondear Milestone Escrow #2 — Integración Yaci DevKit & Preprod",
      recipient: "addr_test1wqmilestoneescrowscript00009999",
      amount_lovelace: 1_200_000_000,
      fee_lovelace: 6_000_000,
      tx_cbor: "84a400818258209a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d50001",
      tx_hash: null,
      threshold: 2,
      signed_by: [
        "aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff",
        "bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff0011",
      ],
      created_by: "Valen (On-Chain)",
      expires_at_ms: now + 18 * 60_000,
      status: "ready",
      created_at_ms: now - 12 * 60_000,
      updated_at_ms: now - 2 * 60_000,
    },
  ];

  const streams: PayrollStream[] = [
    {
      id: "stream-demo-1",
      vault_id: "vault-citax-catalyst",
      beneficiary_alias: "Alice · Smart Contract Dev",
      beneficiary_address: "addr_test1qzcontractoralice11223344556677889900",
      beneficiary_key_hash: "11223344556677889900aabbccddeeff00112233445566778899aabb",
      locker_key_hash: "aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff",
      total_lovelace: 2_400_000_000,
      start_time_ms: now - 10 * day,
      end_time_ms: now + 20 * day,
      recovery_time_ms: now + 50 * day,
      tx_hash: "7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e",
      output_index: 0,
      status: "active",
      created_at_ms: now - 10 * day,
    },
    {
      id: "stream-demo-2",
      vault_id: "vault-citax-catalyst",
      beneficiary_alias: "Bob · Protocol Security",
      beneficiary_address: "addr_test1qzsecuritybob99887766554433221100",
      beneficiary_key_hash: "223344556677889900aabbccddeeff00112233445566778899aabbcc",
      locker_key_hash: "aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff",
      total_lovelace: 1_500_000_000,
      start_time_ms: now - 22 * day,
      end_time_ms: now + 8 * day,
      recovery_time_ms: now + 38 * day,
      tx_hash: "1f2e3d4c5b6a798807162534435261708998a7b6c5d4e3f2a1b0c9d8e7f6a5b4",
      output_index: 1,
      status: "active",
      created_at_ms: now - 22 * day,
    },
  ];

  const escrows: MilestoneEscrow[] = [
    {
      id: "escrow-demo-1",
      vault_id: "vault-citax-catalyst",
      title: "Hito 1 · Auditoría Aiken (Anti-Double-Satisfaction)",
      milestone_hash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      payer: "aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff",
      payee_alias: "AlwaysTrue Audit Team",
      payee_address: "addr_test1qzauditorpayee44556677889900aabbccdd",
      arbiter: "cc33dd44ee55ff6600112233445566778899aabbccddeeff00112233",
      amount_lovelace: 1_800_000_000,
      deadline_ms: now + 14 * day,
      tx_hash: "5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f708192a3b4c5d6e7f809",
      output_index: 0,
      status: "locked",
      settle_tx_hash: null,
      created_at_ms: now - 2 * day,
    },
  ];

  return { vaults, proposals, streams, escrows };
}

const STATUS_LABELS: Record<string, string> = {
  pending: "Pendiente",
  ready: "Lista",
  submitted: "Enviada",
  expired: "Expirada",
  active: "En curso",
  claimed: "Cobrada",
  cancelled: "Cancelada",
  locked: "Bloqueado",
  approved: "Aprobado",
  refunded: "Reembolsado",
  // proposal kinds
  spend: "Pago",
  payroll: "Nómina",
  escrow: "Escrow",
  update_rules: "Cambio de reglas",
  close: "Cierre",
};

/** Spanish label for any proposal kind or proposal / stream / escrow status. */
export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

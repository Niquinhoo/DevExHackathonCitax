import { getLang } from "./i18n";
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
  /** English variants, picked when the UI language is EN. */
  kickerEn: string;
  nameEn: string;
  taglineEn: string;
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
      "Bóveda compartida M-de-N con firmas parciales coordinadas, límite por tx y protocol fee guard on-chain.",
    kickerEn: "Domain 3 · Multisig & Treasury",
    nameEn: "Startup Treasury (2-of-3)",
    taglineEn:
      "Shared M-of-N vault with coordinated partial signatures, per-tx limit and on-chain protocol fee guard.",
    kind: "treasury",
    defaultThreshold: 2,
    defaultMembers: [
      { alias: "Founder 1 (Admin)", role: "founder" },
      { alias: "Founder 2", role: "founder" },
      { alias: "CFO / Advisor", role: "signer" },
    ],
    rules: {
      per_tx_limit_lovelace: 25_000_000_000, // 25,000 ADA
      protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
      allow_list: [],
    },
    activeScripts: ["smart_wallet", "lovelace_spending_limit", "protocol_fee_guard"],
  },
  {
    id: "catalyst-milestone",
    kicker: "Dominio 3 · Catalyst Proof-of-Treasury",
    name: "Catalyst Milestone Vault",
    tagline:
      "Tesorería 2-de-3 optimizada para equipos financiados por Catalyst: nómina lineal Vesting + escrows auditables.",
    kickerEn: "Domain 3 · Catalyst Proof-of-Treasury",
    nameEn: "Catalyst Milestone Vault",
    taglineEn:
      "2-of-3 treasury optimized for Catalyst-funded teams: linear Vesting payroll + auditable escrows.",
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
      protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
      allow_list: [],
    },
    activeScripts: [
      "smart_wallet",
      "lovelace_spending_limit",
      "lovelace_spending_period_limit",
      "protocol_fee_guard",
    ],
  },
  {
    id: "employee-smart-card",
    kicker: "Dominio 4 · Business Smart Account",
    name: "Employee / AI Agent Card (1-de-1)",
    tagline:
      "Cuenta operativa delegada: el operador o agente IA gasta con 1 firma bajo límites inviolables impuestos on-chain.",
    kickerEn: "Domain 4 · Business Smart Account",
    nameEn: "Employee / AI Agent Card (1-of-1)",
    taglineEn:
      "Delegated operating account: the operator or AI agent spends with 1 signature under unbreakable on-chain limits.",
    kind: "smart_account",
    defaultThreshold: 1,
    defaultMembers: [{ alias: "Operador / Agente", role: "operator" }],
    rules: {
      per_tx_limit_lovelace: 100_000_000, // 100 ADA por tx (L1 inline profile <16 KB)
      cooldown_ms: 3 * 60 * 1000, // 3 min anti-loop (o allowlist)
      protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
      allow_list: [],
    },
    activeScripts: [
      "smart_wallet",
      "lovelace_spending_limit",
      "spending_window",
      "protocol_fee_guard",
    ],
  },
];

/**
 * Cardano L1 inline script size estimator (max tx size = 16,384 bytes without CIP-33
 * reference scripts). Measured byte sizes from compiled Plutus V3 scripts on Preprod.
 */
export const MAX_INLINE_EXTRA_GUARDRAILS = 2;
export const CARDANO_MAX_TX_BYTES = 16_384;

export function estimateInlineScriptBudget(rules: VaultRules): {
  extraRulesCount: number;
  estimatedTxBytes: number;
  fitsInlineL1: boolean;
} {
  let scriptBytes = 5_922 + 3_550; // smart_wallet + protocol_fee_guard
  let extra = 0;
  if (rules.per_tx_limit_lovelace && rules.per_tx_limit_lovelace > 0) {
    scriptBytes += 2_255;
    extra += 1;
  }
  if (rules.period_limit_lovelace && rules.period_limit_lovelace > 0 && rules.period_ms) {
    scriptBytes += 2_615;
    extra += 1;
  }
  if (rules.cooldown_ms && rules.cooldown_ms > 0) {
    scriptBytes += 1_825;
    extra += 1;
  }
  if (rules.allow_list && rules.allow_list.length > 0) {
    scriptBytes += 2_129;
    extra += 1;
  }
  if (rules.fee_cap_lovelace && rules.fee_cap_lovelace > 0) {
    scriptBytes += 1_717;
    extra += 1;
  }
  const estimatedTxBytes = scriptBytes + 1_100; // tx body, datum, certificates & witnesses
  return {
    extraRulesCount: extra,
    estimatedTxBytes,
    fitsInlineL1: extra <= MAX_INLINE_EXTRA_GUARDRAILS && estimatedTxBytes <= CARDANO_MAX_TX_BYTES,
  };
}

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
      name: "Citax Main Treasury (Preprod)",
      kind: "treasury",
      network: "preprod",
      wallet_address: "addr_test1wqx0e8e6xa7n3u9t84sy5mqyxqhwepqnpr7rezr6ekvj6ngs6gujr",
      wallet_policy: "0cfc9f3a377d38f0ab3d604a6c04302eec841308fc3c887acd992d4d",
      wallet_token_name: "0722fc0c601447ea992e82b5d0dcf1fdebf71d8a710cfdaa075b375132692ac0",
      settings_policy: "edcc4460c4fdb7873c8425bc9763bbb9ea03575497b5b0c1982a9e89",
      admin_key_hash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      threshold: 2,
      members: [
        { alias: "Mati (Admin)", key_hash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d", role: "founder" },
        { alias: "Valen (On-Chain)", key_hash: "c841bbef107df0196024250f27218b07d2065d936775e9535b56a60d", role: "founder" },
        { alias: "Nico (Off-Chain)", key_hash: "932e8aa6dc11ddaec0501c9a8e30cb59a16a6fe71adba9367961d132", role: "founder" },
      ],
      rules: {
        protocol_fee_bps: 50,
        allow_list: [],
      },
      tx_hash: "06ff7c73ab997f5e11c2d2f0efae50884435f9cdc9cab3474e104cc28acbacaf",
      created_at_ms: now - 2 * hour,
    },
    {
      id: "vault-citax-ops-card",
      name: "AI Agent Card — Smart Account",
      kind: "smart_account",
      network: "preprod",
      wallet_address: "addr_test1wppkzqsk5fekfwfqxytza33snyue7uy3j6gvp4m63yj399q8wwflc",
      wallet_policy: "43610216a27364b92031162ec63099399f70919690c0d77a89251294",
      wallet_token_name: "ba1dc9bd4ac8645d0c95ab149a4e2f1fcbcf7c17d9ce54c0828d7e52bbb8871d",
      settings_policy: "74e446ce76039472164dc90897a85f99d738ba8de9fba4eeb5197489",
      admin_key_hash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      threshold: 1,
      members: [
        { alias: "Operador Cloud / AI", key_hash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d", role: "operator" },
      ],
      rules: {
        per_tx_limit_lovelace: 100_000_000,
        protocol_fee_bps: 50,
        allow_list: [
          "addr_test1qzsuevv3er2xayquzkgtvg3c9pwen6k3ajd3u0vw90dqdcv368s4yd5lth055c6lwuwfhlpn42zajklmmgf5ymsm87vq0f6525",
          "addr_test1qrw6ae9zu2nhkqvrmme9thxhzupxhmwlmdjxsskxeye4h8g4fpm02m75c6uezfd0lpmzak6zk9z6qfym57llkynhew5qsqymrz",
        ],
      },
      tx_hash: "5cae7439f48ece1f29f6e0441339f7141c574be822979073023db7d72b21765c",
      created_at_ms: now - hour,
    },
  ];

  const proposals: Proposal[] = [
    {
      id: "prop-preprod-batch",
      vault_id: "vault-citax-catalyst",
      kind: "payroll",
      description: "Batch atómico 2-de-3 (Preprod): 60 ADA Vesting 30d + 40 ADA Milestone Escrow",
      recipient: "addr_test1wq3dukum8kmu960hemu584wg5mnxwxf3zsege9nkya4ghvg0mmkaq",
      amount_lovelace: 100_000_000,
      fee_lovelace: 1_500_000,
      tx_cbor: "84a40081825820ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446",
      tx_hash: "ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446",
      threshold: 2,
      signed_by: [
        "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
        "c841bbef107df0196024250f27218b07d2065d936775e9535b56a60d",
      ],
      created_by: "Mati (Admin)",
      expires_at_ms: now + 25 * 60_000,
      status: "submitted",
      created_at_ms: now - 15 * 60_000,
      updated_at_ms: now - 14 * 60_000,
    },
    {
      id: "prop-preprod-agent",
      vault_id: "vault-citax-ops-card",
      kind: "spend",
      description: "AI Agent Card Spend (Preprod): 15 ADA a proveedor en Allowlist + 1.5 ADA FeeTag",
      recipient: "addr_test1qzsuevv3er2xayquzkgtvg3c9pwen6k3ajd3u0vw90dqdcv368s4yd5lth055c6lwuwfhlpn42zajklmmgf5ymsm87vq0f6525",
      amount_lovelace: 15_000_000,
      fee_lovelace: 1_500_000,
      tx_cbor: "84a40081825820403ec887843d9099127f282bdbf0b09e279bb6a5bfcfd4eaf2e45ca41c48a23d",
      tx_hash: "403ec887843d9099127f282bdbf0b09e279bb6a5bfcfd4eaf2e45ca41c48a23d",
      threshold: 1,
      signed_by: ["ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d"],
      created_by: "AI Agent / Operador",
      expires_at_ms: now + 18 * 60_000,
      status: "submitted",
      created_at_ms: now - 10 * 60_000,
      updated_at_ms: now - 9 * 60_000,
    },
  ];

  const streams: PayrollStream[] = [
    {
      id: "stream-preprod-1",
      vault_id: "vault-citax-catalyst",
      beneficiary_alias: "Core Dev · Linear Vesting 30d (Preprod)",
      beneficiary_address: "addr_test1qruqj3m4455mdxhw5clkl5k0yalwg7l3rg9f4f42s6zghf0pc7vc76nqsl8as7m4y2yh0u3dstpz25kafprw3njy4hys5jx2ad",
      beneficiary_key_hash: "f0094775aa93699baea3df6fd95f76e88f7e3429a49b56a8146b7783",
      locker_key_hash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      total_lovelace: 60_000_000,
      start_time_ms: now - 15 * 60_000,
      end_time_ms: now + 30 * day,
      recovery_time_ms: now + 60 * day,
      tx_hash: "ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446",
      output_index: 0,
      status: "active",
      created_at_ms: now - 15 * 60_000,
    },
    {
      id: "stream-preprod-2",
      vault_id: "vault-citax-catalyst",
      beneficiary_alias: "Contributor · Vesting Claim Live (Preprod)",
      beneficiary_address: "addr_test1qrw6ae9zu2nhkqvrmme9thxhzupxhmwlmdjxsskxeye4h8g4fpm02m75c6uezfd0lpmzak6zk9z6qfym57llkynhew5qsqymrz",
      beneficiary_key_hash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      locker_key_hash: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      total_lovelace: 15_000_000,
      start_time_ms: now - 25 * 60_000,
      end_time_ms: now - 20 * 60_000,
      recovery_time_ms: now + 60 * 60_000,
      tx_hash: "e988eb0796378b7c52bb03f5112b136f20702b92c4646d69ae1b160052094cc4",
      output_index: 0,
      status: "claimed",
      created_at_ms: now - 25 * 60_000,
    },
  ];

  const escrows: MilestoneEscrow[] = [
    {
      id: "escrow-preprod-1",
      vault_id: "vault-citax-catalyst",
      title: "Hito 1 · Security Audit Milestone (Hardened Preprod)",
      milestone_hash: "ed524b76c2f9b1f7fbd3a6f0ffd60d4739fb63d2dfa7120f979a20ed5a0058a0",
      payer: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      payee_alias: "Audit Contractor (Preprod)",
      payee_address: "addr_test1qp6l50ty4qzctdyldvtapy8sd68zc5vtkrhftpzqlpw8782r8emjws75dwhgp56capjhktae39jumjum2pc9yc4klkyq2t7rct",
      arbiter: "932e8aa6dc11ddaec0501c9a8e30cb59a16a6fe71adba9367961d132",
      amount_lovelace: 30_000_000,
      deadline_ms: now + 14 * day,
      tx_hash: "1bbbb7ebfa4944751d3fe771ae2b39047402c6da7c326aa06fa0f621b5188f49",
      output_index: 0,
      status: "locked",
      settle_tx_hash: null,
      created_at_ms: now - 15 * 60_000,
    },
    {
      id: "escrow-preprod-2",
      vault_id: "vault-citax-catalyst",
      title: "Hito 2 · Deliverable Aprobado (Hardened Preprod)",
      milestone_hash: "ce28c9c0e54de6211525c4d17e30f7dcff902d7e77d71c3f75ba416836c02713",
      payer: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      payee_alias: "UI Contractor (Preprod)",
      payee_address: "addr_test1qp6l50ty4qzctdyldvtapy8sd68zc5vtkrhftpzqlpw8782r8emjws75dwhgp56capjhktae39jumjum2pc9yc4klkyq2t7rct",
      arbiter: "932e8aa6dc11ddaec0501c9a8e30cb59a16a6fe71adba9367961d132",
      amount_lovelace: 20_000_000,
      deadline_ms: now + 7 * day,
      tx_hash: "663036a2346916368d3d516ec48df1df0e3789ddb010fcbaed86dc5549c2a527",
      output_index: 0,
      status: "approved",
      settle_tx_hash: "66b39efbb5e62a8b597d979744f3ad33a5b757a24393f84ec926c564503e65d1",
      created_at_ms: now - 12 * 60_000,
    },
    {
      id: "escrow-preprod-3",
      vault_id: "vault-citax-catalyst",
      title: "Hito 3 · Escape Hatch Refund en Pausa (Preprod)",
      milestone_hash: "617b737e513d8108a8d58ed4352fa23f11f4bd34b41126517f35293f5563f998",
      payer: "ddaee4a2e2a77b0183def255dcd717026beddfdb646842c6c9335b9d",
      payee_alias: "Escape Hatch Proof (Preprod)",
      payee_address: "addr_test1qp6l50ty4qzctdyldvtapy8sd68zc5vtkrhftpzqlpw8782r8emjws75dwhgp56capjhktae39jumjum2pc9yc4klkyq2t7rct",
      arbiter: "932e8aa6dc11ddaec0501c9a8e30cb59a16a6fe71adba9367961d132",
      amount_lovelace: 12_000_000,
      deadline_ms: now - 5 * 60_000,
      tx_hash: "b634c821af24eeadb2da9f726460b15c6b6f789041669e4e727d76041f39f403",
      output_index: 0,
      status: "refunded",
      settle_tx_hash: "34175008c419023b9246d67db5b6dae448040a5a456f9120b30153d45fc4a784",
      created_at_ms: now - 8 * 60_000,
    },
  ];

  return { vaults, proposals, streams, escrows };
}

const STATUS_LABELS_ES: Record<string, string> = {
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

const STATUS_LABELS_EN: Record<string, string> = {
  pending: "Pending",
  ready: "Ready",
  submitted: "Submitted",
  expired: "Expired",
  active: "Active",
  claimed: "Claimed",
  cancelled: "Cancelled",
  locked: "Locked",
  approved: "Approved",
  refunded: "Refunded",
  // proposal kinds
  spend: "Payment",
  payroll: "Payroll",
  escrow: "Escrow",
  update_rules: "Rules change",
  close: "Close",
};

/** Label (in the active UI language) for any proposal kind or proposal / stream / escrow status. */
export function statusLabel(status: string): string {
  const labels = getLang() === "es" ? STATUS_LABELS_ES : STATUS_LABELS_EN;
  return labels[status] ?? status;
}

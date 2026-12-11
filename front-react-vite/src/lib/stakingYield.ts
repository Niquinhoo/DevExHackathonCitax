/**
 * Pure calculator for Cardano native liquid staking yield on a corporate/DAO treasury.
 *
 * Unlike EVM multisigs where yield requires locking funds in third-party DeFi protocols,
 * Cardano treasuries can delegate their stake credential natively to an SPO (~3% APY,
 * zero lockup, zero smart-contract DeFi risk). Note: on-chain SPO delegation for Citax
 * Smart Wallets is planned for roadmap v1.1; this module provides transparent estimates.
 */

export const DEFAULT_CARDANO_STAKING_APY = 0.03; // 3.0% liquid native staking APY
export const DEFAULT_ADA_USD_PRICE = 0.45; // Reference ADA/USD rate for SaaS comparison
export const DEFAULT_PRO_PLAN_USD_MONTHLY = 49; // Citax Pro SaaS tier ($49/mo)
export const DEFAULT_MONTHLY_PROTOCOL_FEES_ADA = 15; // ~10 treasury txs/mo at 1.5 ADA floor

export interface StakingYieldInput {
  balanceAda: number;
  apy?: number;
  adaUsdPrice?: number;
  proPlanUsdMonthly?: number;
  monthlyProtocolFeesAda?: number;
}

export interface StakingYieldEstimate {
  balanceAda: number;
  apy: number;
  adaUsdPrice: number;
  proPlanUsdMonthly: number;
  annualYieldAda: number;
  monthlyYieldAda: number;
  annualYieldUsd: number;
  monthlyYieldUsd: number;
  proPlanMonthlyAda: number;
  totalMonthlyCostAda: number;
  breakEvenProAda: number;
  breakEvenFullAda: number;
  coversProPlan: boolean;
  coversProAndFees: boolean;
  netMonthlySurplusUsd: number;
  coveragePct: number;
}

function nonNegative(value: number, fallback: number): number {
  if (!Number.isFinite(value) || value < 0) return fallback;
  return value;
}

export function computeStakedTreasuryYield(input: StakingYieldInput): StakingYieldEstimate {
  const balanceAda = nonNegative(input.balanceAda, 0);
  const apy = nonNegative(input.apy ?? DEFAULT_CARDANO_STAKING_APY, DEFAULT_CARDANO_STAKING_APY);
  const adaUsdPrice = Math.max(
    0.01,
    nonNegative(input.adaUsdPrice ?? DEFAULT_ADA_USD_PRICE, DEFAULT_ADA_USD_PRICE),
  );
  const proPlanUsdMonthly = nonNegative(
    input.proPlanUsdMonthly ?? DEFAULT_PRO_PLAN_USD_MONTHLY,
    DEFAULT_PRO_PLAN_USD_MONTHLY,
  );
  const monthlyProtocolFeesAda = nonNegative(
    input.monthlyProtocolFeesAda ?? DEFAULT_MONTHLY_PROTOCOL_FEES_ADA,
    DEFAULT_MONTHLY_PROTOCOL_FEES_ADA,
  );

  const annualYieldAda = balanceAda * apy;
  const monthlyYieldAda = annualYieldAda / 12;
  const annualYieldUsd = annualYieldAda * adaUsdPrice;
  const monthlyYieldUsd = monthlyYieldAda * adaUsdPrice;

  const proPlanMonthlyAda = proPlanUsdMonthly / adaUsdPrice;
  const totalMonthlyCostAda = proPlanMonthlyAda + monthlyProtocolFeesAda;

  const breakEvenProAda = apy > 0 ? Math.ceil((proPlanMonthlyAda * 12) / apy) : 0;
  const breakEvenFullAda = apy > 0 ? Math.ceil((totalMonthlyCostAda * 12) / apy) : 0;

  const coversProPlan = proPlanUsdMonthly === 0 || monthlyYieldUsd >= proPlanUsdMonthly;
  const coversProAndFees = monthlyYieldAda >= totalMonthlyCostAda;
  const netMonthlySurplusUsd = monthlyYieldUsd - proPlanUsdMonthly;
  const coveragePct =
    proPlanUsdMonthly > 0 ? Math.round((monthlyYieldUsd / proPlanUsdMonthly) * 1000) / 10 : 100;

  return {
    balanceAda,
    apy,
    adaUsdPrice,
    proPlanUsdMonthly,
    annualYieldAda,
    monthlyYieldAda,
    annualYieldUsd,
    monthlyYieldUsd,
    proPlanMonthlyAda,
    totalMonthlyCostAda,
    breakEvenProAda,
    breakEvenFullAda,
    coversProPlan,
    coversProAndFees,
    netMonthlySurplusUsd,
    coveragePct,
  };
}

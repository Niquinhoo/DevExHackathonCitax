import { useMemo, useState } from "react";
import {
  computeStakedTreasuryYield,
  DEFAULT_ADA_USD_PRICE,
  DEFAULT_CARDANO_STAKING_APY,
  DEFAULT_PRO_PLAN_USD_MONTHLY,
} from "../lib/stakingYield";
import { IconCheck, IconShield } from "./Icons";
import { tr, useLang } from "../lib/i18n";

interface StakingYieldCardProps {
  defaultBalanceAda?: number;
  compact?: boolean;
}

export function StakingYieldCard({
  defaultBalanceAda = 60_000,
  compact = false,
}: StakingYieldCardProps) {
  const lang = useLang();
  const [balanceAda, setBalanceAda] = useState<number>(defaultBalanceAda);
  const [apyPct, setApyPct] = useState<number>(DEFAULT_CARDANO_STAKING_APY * 100);

  const estimate = useMemo(
    () =>
      computeStakedTreasuryYield({
        balanceAda,
        apy: apyPct / 100,
        adaUsdPrice: DEFAULT_ADA_USD_PRICE,
        proPlanUsdMonthly: DEFAULT_PRO_PLAN_USD_MONTHLY,
      }),
    [balanceAda, apyPct],
  );

  const missingForProAda = Math.max(0, estimate.breakEvenProAda - balanceAda);

  return (
    <section className={compact ? "stack-sm" : "section-card stack-sm"} aria-label="Self-Funding Staked Treasury">
      <div className="row-between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <span className="kicker">
            {tr(lang, "Ventaja nativa de Cardano", "Cardano-Native Advantage")}
          </span>
          <h2 className="section-card-title" style={{ marginTop: 2 }}>
            Self-Funding Staked Treasury
          </h2>
        </div>
        <span className={`pill ${estimate.coversProPlan ? "ok" : "cobalt"}`}>
          {estimate.coversProPlan ? (
            <>
              <IconCheck size={11} /> Self-Funded Pro Plan
            </>
          ) : (
            `${estimate.coveragePct.toFixed(0)}% ${tr(lang, "del plan Pro", "of Pro plan")}`
          )}
        </span>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor={compact ? "stakeBalCompact" : "stakeBalFull"}>
            {tr(lang, "Tesorería delegada (ADA)", "Delegated Treasury (ADA)")}
          </label>
          <input
            id={compact ? "stakeBalCompact" : "stakeBalFull"}
            type="number"
            min={0}
            step={1000}
            className="input tabular"
            value={balanceAda}
            onChange={(e) => setBalanceAda(Math.max(0, Number(e.target.value) || 0))}
          />
        </div>
        <div className="field">
          <label htmlFor={compact ? "stakeApyCompact" : "stakeApyFull"}>
            {tr(lang, "APY nativo SPO (%)", "Native SPO APY (%)")}
          </label>
          <input
            id={compact ? "stakeApyCompact" : "stakeApyFull"}
            type="number"
            min={0}
            max={10}
            step={0.1}
            className="input tabular"
            value={apyPct}
            onChange={(e) => setApyPct(Math.max(0, Math.min(10, Number(e.target.value) || 0)))}
          />
        </div>
      </div>

      <input
        type="range"
        aria-label={tr(lang, "Ajustar balance de tesorería en ADA", "Adjust treasury balance in ADA")}
        min={5_000}
        max={250_000}
        step={5_000}
        value={Math.min(250_000, balanceAda)}
        onChange={(e) => setBalanceAda(Number(e.target.value))}
        style={{ width: "100%", accentColor: "var(--primary)" }}
      />

      <dl className="kpi-strip">
        <div>
          <dt>{tr(lang, "Yield mensual", "Monthly Yield")}</dt>
          <dd className="tabular">{estimate.monthlyYieldAda.toFixed(1)} ADA</dd>
          <dd className="kpi-sub">
            ≈ ${estimate.monthlyYieldUsd.toFixed(2)} {tr(lang, "USD/mes", "USD/mo")}
          </dd>
        </div>
        <div>
          <dt>{tr(lang, "Yield anual", "Annual Yield")}</dt>
          <dd className="tabular">{Math.round(estimate.annualYieldAda).toLocaleString("en-US")} ADA</dd>
          <dd className="kpi-sub">
            ≈ ${Math.round(estimate.annualYieldUsd).toLocaleString("en-US")}{" "}
            {tr(lang, "USD/año", "USD/yr")}
          </dd>
        </div>
        <div>
          <dt>
            {tr(lang, "Equilibrio Pro", "Pro Breakeven")} (${DEFAULT_PRO_PLAN_USD_MONTHLY}/mo)
          </dt>
          <dd className="tabular">{estimate.breakEvenProAda.toLocaleString("en-US")} ADA</dd>
          <dd className="kpi-sub">
            {estimate.coversProPlan
              ? `${tr(lang, "Superávit", "Surplus")} +$${estimate.netMonthlySurplusUsd.toFixed(2)}/${tr(lang, "mes", "mo")}`
              : `${tr(lang, "Faltan", "Needs")} ${missingForProAda.toLocaleString("en-US")} ADA`}
          </dd>
        </div>
      </dl>

      <div className="field-hint row-wrap" style={{ gap: 6 }}>
        <IconShield size={13} />
        <span>
          Liquid native staking — 0 lockup, 0 DeFi risk (
          {tr(lang, "delegación SPO en roadmap v1.1", "SPO delegation on v1.1 roadmap")} · ref. $
          {DEFAULT_ADA_USD_PRICE.toFixed(2)}/ADA).
        </span>
      </div>
    </section>
  );
}

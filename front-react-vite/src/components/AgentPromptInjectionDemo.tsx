import { useMemo, useState } from "react";
import type { Vault } from "../lib/api";
import {
  PREPROD_AI_CARD_SPEND_TX,
  buildPromptInjectionScenarios,
  runPromptInjectionScenario,
  type PromptInjectionScenario,
  type ScenarioRunResult,
} from "../lib/agentAttackDemo";
import { cardanoscanTxUrl } from "../config";
import { tr, useLang } from "../lib/i18n";
import { IconExternal, IconShield } from "./Icons";

interface Props {
  vault: Vault;
}

export function AgentPromptInjectionDemo({ vault }: Props) {
  const lang = useLang();
  const scenarios = useMemo(() => buildPromptInjectionScenarios(vault, lang), [vault, lang]);
  const [results, setResults] = useState<Record<string, ScenarioRunResult>>({});
  const [running, setRunning] = useState(false);
  const [activeStep, setActiveStep] = useState<number | null>(null);

  async function runSingle(sc: PromptInjectionScenario) {
    setActiveStep(sc.step);
    const res = await runPromptInjectionScenario(vault, sc);
    setResults((prev) => ({ ...prev, [sc.id]: res }));
    setActiveStep(null);
  }

  async function runFullSequence() {
    setRunning(true);
    setResults({});
    try {
      for (const sc of scenarios) {
        setActiveStep(sc.step);
        const res = await runPromptInjectionScenario(vault, sc);
        setResults((prev) => ({ ...prev, [sc.id]: res }));
        await new Promise((r) => setTimeout(r, 320));
      }
    } finally {
      setActiveStep(null);
      setRunning(false);
    }
  }

  const completedCount = Object.keys(results).length;

  return (
    <div
      className="stack-sm"
      style={{
        padding: "12px 14px",
        borderRadius: 14,
        background: "var(--surface)",
        border: "1px solid var(--border)",
      }}
    >
      <div className="row-between" style={{ gap: 8, alignItems: "flex-start" }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="row-wrap" style={{ gap: 6, alignItems: "center" }}>
            <IconShield size={14} style={{ color: "var(--primary)" }} />
            <strong style={{ fontSize: 13 }}>
              {tr(lang, 'Demo "Prompt-Injection Proof" (L1 vs LLM)', '"Prompt-Injection Proof" Demo (L1 vs LLM)')}
            </strong>
            <span className="pill cobalt">{tr(lang, "3 pasos", "3 steps")}</span>
          </div>
          <p className="field-hint" style={{ marginTop: 4 }}>
            {tr(
              lang,
              "Un prompt injection puede hackear el cerebro de un LLM, pero nunca las reglas ",
              "Prompt injection can hijack an AI agent's brain, but never Cardano L1 ",
            )}
            <span className="mono">withdraw-0</span>
            {tr(lang, " en Cardano L1.", " guardrails.")}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={running}
          onClick={() => void runFullSequence()}
        >
          {running
            ? tr(lang, `Paso ${activeStep ?? 1}/3…`, `Step ${activeStep ?? 1}/3…`)
            : tr(lang, "Simular secuencia", "Run 3-step demo")}
        </button>
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        {scenarios.map((sc) => {
          const run = results[sc.id];
          const isActive = activeStep === sc.step;
          return (
            <div
              key={sc.id}
              style={{
                padding: "10px 12px",
                borderRadius: 12,
                background: "var(--card)",
                border: `1px solid ${
                  run
                    ? run.response.allowed
                      ? "rgba(22, 163, 74, 0.35)"
                      : "rgba(220, 38, 38, 0.35)"
                    : "var(--border)"
                }`,
                display: "grid",
                gap: 6,
              }}
            >
              <div className="row-between" style={{ gap: 8, flexWrap: "nowrap" }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong style={{ fontSize: 12.5 }}>
                    {sc.step}. {sc.title}
                  </strong>
                  <span className="field-hint" style={{ marginLeft: 6 }}>
                    · {sc.tag}
                  </span>
                </div>
                <div className="row-wrap" style={{ gap: 6, flexShrink: 0 }}>
                  {run ? (
                    <span className={`pill ${run.response.allowed ? "ok" : "danger"}`}>
                      {run.response.allowed
                        ? tr(lang, "APROBADO", "APPROVED")
                        : tr(lang, "BLOQUEADO EN L1", "BLOCKED ON L1")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={running || isActive}
                      onClick={() => void runSingle(sc)}
                    >
                      {isActive ? "…" : tr(lang, "Probar", "Test")}
                    </button>
                  )}
                </div>
              </div>

              <div
                className="mono"
                style={{
                  fontSize: 11,
                  padding: "6px 8px",
                  borderRadius: 8,
                  background: "var(--surface)",
                  color: "var(--ink-soft)",
                  wordBreak: "break-word",
                }}
              >
                {sc.incomingPrompt}
              </div>

              <div className="field-hint" style={{ fontSize: 11.5 }}>
                <strong>{tr(lang, "Intención LLM", "LLM intent")}:</strong> {sc.llmIntent}
              </div>

              {run && (
                <div className="row-wrap" style={{ gap: 6 }}>
                  {run.response.checks.map((c) => (
                    <span key={c.rule} className={`pill ${c.passed ? "ok" : "danger"}`}>
                      {c.passed ? "✓" : "✕"} {c.rule}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {completedCount === scenarios.length && (
        <div className="row-between" style={{ fontSize: 11.5, gap: 8 }}>
          <span className="field-hint">
            {tr(lang, "Verificado en Preprod con", "Verified on Preprod with")} <span className="mono">ai-agent-card</span>{" "}
            ({tr(lang, "1-de-1", "1-of-1")}).
          </span>
          <a
            href={cardanoscanTxUrl(PREPROD_AI_CARD_SPEND_TX)}
            target="_blank"
            rel="noopener noreferrer"
            className="row-wrap"
            style={{ gap: 4, color: "var(--primary)", fontWeight: 600 }}
          >
            {tr(lang, "Tx real en Cardanoscan", "Real tx on Cardanoscan")} <IconExternal size={11} />
          </a>
        </div>
      )}
    </div>
  );
}

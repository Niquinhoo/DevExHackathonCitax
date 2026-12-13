import { cardanoscanTxUrl } from "../config";
import type { Vault } from "../lib/api";
import { tr, useLang } from "../lib/i18n";
import type { ConnectedWalletSession } from "../lib/wallet";
import { IconAudit, IconChevronRight, IconExternal, IconShield, IconStream, IconVault } from "./Icons";

const VIDEO_90S_URL = "https://www.youtube.com/watch?v=6KrDKj1Baro";
const PREPROD_FAUCET_URL = "https://docs.cardano.org/cardano-testnets/tools/faucet";

const VERIFIED_PREPROD_TXS = [
  {
    labelEs: "Batch Atómico 2-de-3 (Vesting + Escrow + FeeTag en 1 tx)",
    labelEn: "2-of-3 Atomic Batch (Vesting + Escrow + FeeTag in 1 tx)",
    txHash: "ecdd1cd61e5f90df4f6825bc53f880dc76153fbaf15df6adb69e5cc9d15f2446",
  },
  {
    labelEs: "Linear Vesting Claim en vivo (15 tADA)",
    labelEn: "Live Linear Vesting Claim (15 tADA)",
    txHash: "e988eb0796378b7c52bb03f5112b136f20702b92c4646d69ae1b160052094cc4",
  },
  {
    labelEs: "milestone_escrow endurecido · Approve (20 tADA)",
    labelEn: "Hardened milestone_escrow · Approve (20 tADA)",
    txHash: "66b39efbb5e62a8b597d979744f3ad33a5b757a24393f84ec926c564503e65d1",
  },
  {
    labelEs: "Escape Hatch · Refund con protocolo pausado",
    labelEn: "Escape Hatch · Refund while protocol is paused",
    txHash: "34175008c419023b9246d67db5b6dae448040a5a456f9120b30153d45fc4a784",
  },
  {
    labelEs: "CIP-33 AI Agent Card (5 guardrails + fee guard en 1,656 B)",
    labelEn: "CIP-33 AI Agent Card (5 guardrails + fee guard in 1,656 B)",
    txHash: "aa821ff72317114213e97eae7b7029909509ae24f31d9deb91a7db766bd2fa30",
  },
];

interface TryGuideProps {
  vaults: Vault[];
  walletSession: ConnectedWalletSession | null;
  onSelectVault: (vaultId: string) => void;
  onOpenDashboard: () => void;
  onOpenPayroll: () => void;
  onOpenVaults: () => void;
  onOpenAudit: (vaultId: string) => void;
}

export function TryGuide({
  vaults,
  walletSession,
  onSelectVault,
  onOpenDashboard,
  onOpenPayroll,
  onOpenVaults,
  onOpenAudit,
}: TryGuideProps) {
  const lang = useLang();
  const mainVault = vaults.find((v) => v.kind === "treasury") ?? vaults[0];
  const aiVault = vaults.find((v) => v.kind === "smart_account") ?? vaults[0];

  return (
    <div className="stack-md">
      <div className="view-header">
        <div>
          <span className="kicker">
            {tr(lang, "Recorrido interactivo · 2 minutos", "Interactive Walkthrough · 2 Minutes")}
          </span>
          <h1 className="view-title">
            {tr(lang, "Probá Citax Vault en Preprod", "Try Citax Vault on Preprod")}
          </h1>
        </div>
        <div className="row-wrap" style={{ gap: 8 }}>
          <a
            href={VIDEO_90S_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary btn-sm"
          >
            {tr(lang, "Ver video 90s (3 wallets)", "Watch 90s Demo (3 wallets)")}{" "}
            <IconExternal size={12} />
          </a>
          <a
            href={PREPROD_FAUCET_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm"
          >
            {tr(lang, "Faucet tADA Preprod", "Preprod tADA Faucet")} <IconExternal size={12} />
          </a>
        </div>
      </div>

      {/* Honest Scope Card: No Wallet vs CIP-30 Wallet */}
      <section className="section-card" style={{ padding: "16px 18px" }}>
        <div className="row-between" style={{ gap: 8, marginBottom: 10 }}>
          <div className="row-wrap" style={{ gap: 6, alignItems: "center" }}>
            <IconShield size={15} style={{ color: "var(--primary)" }} />
            <h2 className="section-card-title" style={{ margin: 0 }}>
              {tr(
                lang,
                "Qué podés probar sin wallet vs. qué requiere CIP-30 en Preprod",
                "What Works Without a Wallet vs. What Requires a Preprod CIP-30 Wallet",
              )}
            </h2>
          </div>
          <span className={`pill ${walletSession ? "ok" : "cobalt"}`}>
            {walletSession
              ? tr(lang, `Wallet conectada: ${walletSession.name}`, `Wallet connected: ${walletSession.name}`)
              : tr(lang, "Modo solo lectura (sin wallet)", "Read-only mode (no wallet)")}
          </span>
        </div>

        <div className="grid-2" style={{ gap: 12 }}>
          <div
            style={{
              padding: "12px 14px",
              borderRadius: 12,
              background: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            <strong style={{ fontSize: 13, color: "var(--ok)" }}>
              ✓ {tr(lang, "Disponible ahora mismo (sin wallet)", "Available right now (no wallet needed)")}
            </strong>
            <ul style={{ margin: "8px 0 0 18px", fontSize: 12.5, lineHeight: 1.55, color: "var(--ink-soft)" }}>
              <li>{tr(lang, "Consultar saldos UTxO reales en Cardano Preprod (400 ADA + 186.5 ADA).", "Inspect live Cardano Preprod UTxO balances (400 ADA + 186.5 ADA).")}</li>
              <li>{tr(lang, "Correr la demo de 3 pasos 'Prompt-Injection Proof' (L1 vs LLM).", "Run the 3-step 'Prompt-Injection Proof' AI Agent demo (L1 vs LLM).")}</li>
              <li>{tr(lang, "Probar el Simulador Pre-Flight de 4 reglas withdraw-0 y fees (0.50%).", "Test the 4-rule withdraw-0 Pre-Flight Simulator & 0.50% fee math.")}</li>
              <li>{tr(lang, "Explorar Lote (1 firma), presets <16 KB y calculadora Staking ~3% APY.", "Explore Batch Payroll (1 sig), <16 KB presets & ~3% APY staking calculator.")}</li>
              <li>{tr(lang, "Descargar CSV contable y Catalyst PoA (.md/.json + SHA-256) en /audit.", "Download accounting CSV & Catalyst PoA (.md/.json + SHA-256) on /audit.")}</li>
            </ul>
          </div>

          <div
            style={{
              padding: "12px 14px",
              borderRadius: 12,
              background: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            <strong style={{ fontSize: 13, color: "var(--primary)" }}>
              ⚡ {tr(lang, "Requiere wallet CIP-30 en Preprod (Lace / Eternl / Nami)", "Requires a Preprod CIP-30 wallet (Lace / Eternl / Nami)")}
            </strong>
            <ul style={{ margin: "8px 0 0 18px", fontSize: 12.5, lineHeight: 1.55, color: "var(--ink-soft)" }}>
              <li>{tr(lang, "Crear bóvedas on-chain y depositar tADA reales.", "Create new on-chain vaults and deposit real Preprod tADA.")}</li>
              <li>{tr(lang, "Firmar propuestas multisig M-de-N (partialSign) y enviar a Cardano.", "Co-sign M-of-N multisig proposals (partialSign) and submit to Cardano.")}</li>
              <li>{tr(lang, "Reclamar streams Linear Vesting y aprobar/reembolsar milestone_escrow.", "Claim Linear Vesting streams and approve/refund milestone_escrow.")}</li>
              <li>{tr(lang, "Firmar criptográficamente el Catalyst PoA con CIP-8 (wallet.signData).", "Cryptographically sign Catalyst PoA reports with CIP-8 (wallet.signData).")}</li>
            </ul>
            <p className="field-hint" style={{ marginTop: 8, fontSize: 11.5 }}>
              {tr(
                lang,
                "Para evitar links falsos, las acciones de envío on-chain quedan deshabilitadas sin wallet. Podés ver el flujo completo firmado con 3 wallets reales en el video de 90s arriba.",
                "To avoid synthetic tx hashes, on-chain submit buttons stay disabled without a wallet. Watch the full 3-wallet live signing flow in the 90s video above.",
              )}
            </p>
          </div>
        </div>
      </section>

      {/* 5-Step Guided Walkthrough */}
      <section className="section-card" style={{ padding: "16px 18px" }}>
        <div className="section-card-head" style={{ marginBottom: 12 }}>
          <h2 className="section-card-title">
            {tr(lang, "5 pasos para verificar todo el stack", "5 Steps to Verify the Full Stack")}
          </h2>
          <span className="pill cobalt">Preprod Live</span>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          {/* Step 1 */}
          <div className="list-row" style={{ alignItems: "flex-start", gap: 12 }}>
            <div className="row-text" style={{ flex: 1 }}>
              <span className="row-title">
                1. {tr(lang, "Inspeccionar Tesorería Real en Preprod & CIP-33 (1.6 KB)", "Inspect Live Preprod Treasury & CIP-33 (1.6 KB)")}
              </span>
              <span className="row-sub" style={{ whiteSpace: "normal" }}>
                {tr(
                  lang,
                  "Verificá los saldos reales (400 ADA + 186.5 ADA) y las 5 transacciones clave confirmadas en Cardanoscan, incluido el vault CIP-33 de 5 guardrails.",
                  "Inspect real Preprod balances (400 ADA + 186.5 ADA) and 5 confirmed Cardanoscan proofs including the 5-guardrail CIP-33 vault.",
                )}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => {
                if (mainVault) onSelectVault(mainVault.id);
                onOpenDashboard();
              }}
            >
              <IconVault size={13} />
              {tr(lang, "Abrir Tesorería", "Open Treasury")}
              <IconChevronRight size={13} />
            </button>
          </div>

          {/* Step 2 */}
          <div className="list-row" style={{ alignItems: "flex-start", gap: 12 }}>
            <div className="row-text" style={{ flex: 1 }}>
              <span className="row-title">
                2. {tr(lang, "AI Agent Card · Demo 'Prompt-Injection Proof' + Mini MCP", "AI Agent Card · 'Prompt-Injection Proof' Demo + Mini MCP")}
              </span>
              <span className="row-sub" style={{ whiteSpace: "normal" }}>
                {tr(
                  lang,
                  "Cambiá a AI Agent Card y abrí 'Agente IA' → 'Simular secuencia' para ver cómo L1 bloquea sobregastos y desvíos aunque el LLM sea hackeado. CLI MCP: npm --prefix off-chain run mcp",
                  "Switch to AI Agent Card and open 'AI Agent' → 'Run 3-step demo' to see L1 withdraw-0 block overspends and hijacks even if the LLM is compromised. MCP CLI: npm --prefix off-chain run mcp",
                )}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (aiVault) onSelectVault(aiVault.id);
                onOpenDashboard();
              }}
            >
              <IconShield size={13} />
              {tr(lang, "Abrir AI Agent Card", "Open AI Agent Card")}
              <IconChevronRight size={13} />
            </button>
          </div>

          {/* Step 3 */}
          <div className="list-row" style={{ alignItems: "flex-start", gap: 12 }}>
            <div className="row-text" style={{ flex: 1 }}>
              <span className="row-title">
                3. {tr(lang, "Simulador Pre-Flight (4 reglas withdraw-0 + Anti-Poisoning)", "Pre-Flight Simulator (4 withdraw-0 Rules + Anti-Poisoning)")}
              </span>
              <span className="row-sub" style={{ whiteSpace: "normal" }}>
                {tr(
                  lang,
                  "En AI Agent Card, tocá 'Enviar desde la bóveda': probá 100 ADA (bloqueado) vs 15 ADA (OK con 0.50% FeeTag, mín. 1.5 ADA) sin necesidad de wallet.",
                  "On AI Agent Card, click 'Send from vault': test 100 ADA (blocked) vs 15 ADA (passes with 0.50% FeeTag, 1.5 ADA floor) without needing a wallet.",
                )}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (aiVault) onSelectVault(aiVault.id);
                onOpenDashboard();
              }}
            >
              {tr(lang, "Ir al Dashboard", "Go to Dashboard")}
              <IconChevronRight size={13} />
            </button>
          </div>

          {/* Step 4 */}
          <div className="list-row" style={{ alignItems: "flex-start", gap: 12 }}>
            <div className="row-text" style={{ flex: 1 }}>
              <span className="row-title">
                4. {tr(lang, "Nómina Batch (1 firma → 25) & Staking Auto-Financiado (~3% APY)", "Atomic Batch Payroll (1 sig → 25) & Self-Funding Staking (~3% APY)")}
              </span>
              <span className="row-sub" style={{ whiteSpace: "normal" }}>
                {tr(
                  lang,
                  "Explorá Pagos ('Lote 1 firma' 150 ADA, Vesting en vivo y Escrows) y Bóvedas (estimador de bytes <16 KB y calculadora Self-Funding Staked Treasury).",
                  "Explore Payments (150 ADA 1-sig Batch, live Vesting & Escrows) and Vaults (<16 KB L1 byte estimator & Self-Funding Staked Treasury calculator).",
                )}
              </span>
            </div>
            <div className="row-wrap" style={{ gap: 6 }}>
              <button type="button" className="btn btn-sm" onClick={onOpenPayroll}>
                <IconStream size={13} />
                {tr(lang, "Pagos", "Payments")}
              </button>
              <button type="button" className="btn btn-sm" onClick={onOpenVaults}>
                <IconVault size={13} />
                {tr(lang, "Bóvedas", "Vaults")}
              </button>
            </div>
          </div>

          {/* Step 5 */}
          <div className="list-row" style={{ alignItems: "flex-start", gap: 12 }}>
            <div className="row-text" style={{ flex: 1 }}>
              <span className="row-title">
                5. {tr(lang, "Portal Público /audit + Catalyst PoA (SHA-256 & CIP-8)", "Public /audit Portal + Catalyst PoA (SHA-256 & CIP-8)")}
              </span>
              <span className="row-sub" style={{ whiteSpace: "normal" }}>
                {tr(
                  lang,
                  "Abrí la vista de solo lectura para votantes de Project Catalyst, descargá el reporte PoA (.md/.json) con hash SHA-256 y el libro contable CSV.",
                  "Open the read-only portal for Project Catalyst voters, export the PoA report (.md/.json) with SHA-256 digest and accounting CSV.",
                )}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onOpenAudit(mainVault?.id ?? "vault-citax-catalyst")}
            >
              <IconAudit size={13} />
              {tr(lang, "Abrir /audit", "Open /audit")}
              <IconChevronRight size={13} />
            </button>
          </div>
        </div>
      </section>

      {/* Verified Preprod Cardanoscan Proofs */}
      <section className="section-card" style={{ padding: "16px 18px" }}>
        <div className="section-card-head" style={{ marginBottom: 10 }}>
          <h2 className="section-card-title">
            {tr(lang, "Pruebas on-chain verificables en Preprod Cardanoscan", "Verifiable On-Chain Proofs on Preprod Cardanoscan")}
          </h2>
          <span className="pill ok">100% Redeemers Live</span>
        </div>
        <div style={{ display: "grid", gap: 6 }}>
          {VERIFIED_PREPROD_TXS.map((item) => (
            <div key={item.txHash} className="list-row" style={{ padding: "8px 0" }}>
              <span style={{ fontSize: 12.5, fontWeight: 500 }}>
                {tr(lang, item.labelEs, item.labelEn)}
              </span>
              <a
                href={cardanoscanTxUrl(item.txHash)}
                target="_blank"
                rel="noopener noreferrer"
                className="mono row-wrap"
                style={{ fontSize: 11.5, gap: 4, color: "var(--primary)", flexShrink: 0 }}
              >
                {item.txHash.slice(0, 8)}…{item.txHash.slice(-4)} <IconExternal size={11} />
              </a>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

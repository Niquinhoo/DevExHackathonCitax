import { useMemo, useState } from "react";
import type { CreateProposalPayload, ProposalKind, Vault } from "../lib/api";
import {
  formatAdaCompact,
  simulatePreFlight,
} from "../lib/citaxProtocol";
import type { ConnectedWalletSession } from "../lib/wallet";
import { IconCheck, IconPullRequest, IconShield, IconX } from "./Icons";

interface PreFlightSimulatorProps {
  vault: Vault;
  vaultBalanceAda: number;
  walletSession: ConnectedWalletSession | null;
  onCreateProposal: (vaultId: string, payload: CreateProposalPayload) => Promise<void>;
}

export function PreFlightSimulator({
  vault,
  vaultBalanceAda,
  walletSession,
  onCreateProposal,
}: PreFlightSimulatorProps) {
  const [kind, setKind] = useState<ProposalKind>("spend");
  const [description, setDescription] = useState("Pago operativo a proveedor de infraestructura");
  const [recipient, setRecipient] = useState(
    vault.rules.allow_list?.[0] ?? "addr_test1qzdemetercloudbilling998877665544332211"
  );
  const [amountAda, setAmountAda] = useState<number>(
    vault.kind === "smart_account" ? 100 : 1200
  );
  const [spentPeriodAda, setSpentPeriodAda] = useState<number>(
    vault.kind === "smart_account" ? 220 : 4500
  );
  const [minutesSinceLast, setMinutesSinceLast] = useState<number>(75);
  const [protocolPaused, setProtocolPaused] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const report = useMemo(
    () =>
      simulatePreFlight(vault, {
        amountAda,
        recipient,
        spentInCurrentPeriodAda: spentPeriodAda,
        minutesSinceLastSpend: minutesSinceLast,
        estimatedTxFeeAda: 0.45,
        protocolPaused,
        vaultBalanceAda,
      }),
    [vault, amountAda, recipient, spentPeriodAda, minutesSinceLast, protocolPaused, vaultBalanceAda]
  );

  async function handlePropose() {
    setFeedback(null);
    if (!report.allPassed) {
      setFeedback({
        ok: false,
        msg: "La simulación Pre-Flight detectó reglas violadas. Ajustá el monto/parámetros antes de firmar.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const signer = walletSession?.paymentKeyHash ?? vault.members[0]?.key_hash;
      const demoCbor = `84a40081825820${Date.now().toString(16).padStart(64, "0").slice(0, 64)}0001`;
      await onCreateProposal(vault.id, {
        kind,
        description: description.trim() || "Propuesta de gasto desde Pre-Flight",
        recipient: recipient.trim(),
        amount_lovelace: Number(report.amountLovelace),
        fee_lovelace: Number(report.protocolFeeLovelace),
        tx_cbor: demoCbor,
        signer_key_hash: signer,
        created_by: walletSession?.name ?? vault.members[0]?.alias ?? "Operador",
      });
      setFeedback({
        ok: true,
        msg: `Propuesta enviada a la bandeja Multisig (${vault.threshold > 1 ? `1/${vault.threshold} firmas` : "lista para enviar"}).`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card stack-md">
      <div className="row-between">
        <div>
          <div className="kicker">
            <IconShield size={13} /> Simulador Pre-Flight de Políticas
          </div>
          <h3 className="card-title">Evaluación On-Chain antes de abrir la wallet</h3>
          <p className="card-desc">
            Verifica localmente cada regla <code className="mono">withdraw-0</code> y calcula el
            fee exacto de <code className="mono">protocol_fee_guard</code> sin gastar gas ni
            sufrir errores crípticos de Plutus.
          </p>
        </div>
        <span className={`pill ${report.allPassed ? "ok" : "danger"}`}>
          <span className={`status-dot ${report.allPassed ? "ok" : "danger"}`} />
          {report.allPassed ? "Apto para firmar" : "Bloqueado por política"}
        </span>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="pfKind">Tipo de operación</label>
          <select
            id="pfKind"
            className="select"
            value={kind}
            onChange={(e) => setKind(e.target.value as ProposalKind)}
          >
            <option value="spend">Pago directo desde bóveda</option>
            <option value="payroll">Fondeo atómico de Nómina (Vesting)</option>
            <option value="escrow">Fondeo atómico de Milestone Escrow</option>
          </select>
        </div>

        <div className="field">
          <label htmlFor="pfAmount">Monto a enviar (ADA)</label>
          <input
            id="pfAmount"
            type="number"
            min={0}
            step="10"
            className="input tabular"
            value={amountAda}
            onChange={(e) => setAmountAda(Number(e.target.value) || 0)}
          />
        </div>

        <div className="field">
          <label htmlFor="pfRecipient">Dirección destinatario</label>
          <input
            id="pfRecipient"
            className="input mono"
            style={{ fontSize: 12 }}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="pfDesc">Concepto (visible en bandeja PRs y auditoría)</label>
          <input
            id="pfDesc"
            className="input"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
      </div>

      {/* Interactive stress controls */}
      <div className="grid-3">
        <div className="field">
          <label htmlFor="pfPeriodSpent">Gastado en período actual (ADA)</label>
          <input
            id="pfPeriodSpent"
            type="number"
            min={0}
            className="input tabular"
            value={spentPeriodAda}
            onChange={(e) => setSpentPeriodAda(Number(e.target.value) || 0)}
          />
        </div>
        <div className="field">
          <label htmlFor="pfCooldown">Minutos desde último gasto</label>
          <input
            id="pfCooldown"
            type="number"
            min={0}
            className="input tabular"
            value={minutesSinceLast}
            onChange={(e) => setMinutesSinceLast(Number(e.target.value) || 0)}
          />
        </div>
        <div className="field" style={{ justifyContent: "flex-end" }}>
          <label className="row-wrap" style={{ cursor: "pointer", padding: "8px 0" }}>
            <input
              type="checkbox"
              checked={protocolPaused}
              onChange={(e) => setProtocolPaused(e.target.checked)}
            />
            <span>Simular pause_protocol = True</span>
          </label>
        </div>
      </div>

      {/* Checklist Results */}
      <div className="stack-sm">
        {report.checks.map((c) => (
          <div key={c.script} className={`rule-row ${c.passed ? "pass" : "fail"}`}>
            <div className="stack-sm" style={{ gap: 2 }}>
              <div className="row-wrap" style={{ gap: 8 }}>
                <strong style={{ fontSize: 13 }}>{c.rule}</strong>
                <span className="pill mono" style={{ fontSize: 10.5 }}>
                  {c.script}
                </span>
              </div>
              <span style={{ fontSize: 12.5, color: c.passed ? "var(--muted)" : "var(--danger)" }}>
                {c.detail}
              </span>
            </div>
            <span className={`pill ${c.passed ? "ok" : "danger"}`}>
              {c.passed ? <IconCheck size={12} /> : <IconX size={12} />}
              {c.passed ? "PASS" : "RECHAZA"}
            </span>
          </div>
        ))}
      </div>

      {/* Fee Breakdown + Submit Proposal */}
      <div className="row-between" style={{ paddingTop: 6, borderTop: "1px solid var(--border)" }}>
        <div className="row-wrap" style={{ gap: 16 }}>
          <div>
            <div className="field-hint">Fee protocolo (FeeTag)</div>
            <strong className="tabular">{formatAdaCompact(report.protocolFeeLovelace)}</strong>
          </div>
          <div>
            <div className="field-hint">Salida total de bóveda</div>
            <strong className="tabular">{formatAdaCompact(report.totalVaultOutflowLovelace)}</strong>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          disabled={!report.allPassed || submitting}
          onClick={handlePropose}
        >
          <IconPullRequest size={14} />
          {submitting ? "Creando propuesta..." : "Crear Propuesta Multisig"}
        </button>
      </div>

      {feedback && (
        <div className={`note-box ${feedback.ok ? "ok" : "danger"}`}>{feedback.msg}</div>
      )}
    </div>
  );
}

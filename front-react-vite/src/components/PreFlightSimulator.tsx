import { useMemo, useState } from "react";
import type { CreateProposalPayload, ProposalKind, Vault } from "../lib/api";
import { formatAdaCompact, simulatePreFlight } from "../lib/citaxProtocol";
import { errorMessage, getVaultDeployment, liveBlocker, liveMode, liveSpend } from "../lib/citax";
import type { ConnectedWalletSession } from "../lib/wallet";
import { IconCheck, IconChevronDown, IconSend, IconX } from "./Icons";

interface PreFlightSimulatorProps {
  vault: Vault;
  vaultBalanceAda: number;
  walletSession: ConnectedWalletSession | null;
  onCreateProposal: (vaultId: string, payload: CreateProposalPayload) => Promise<void>;
  onClose: () => void;
}

export function PreFlightSimulator({
  vault,
  vaultBalanceAda,
  walletSession,
  onCreateProposal,
  onClose,
}: PreFlightSimulatorProps) {
  const [kind, setKind] = useState<ProposalKind>("spend");
  const [amountAda, setAmountAda] = useState<number>(
    vault.kind === "smart_account" ? 100 : 1200
  );
  const [recipient, setRecipient] = useState(
    vault.rules.allow_list?.[0] ?? "addr_test1qzdemetercloudbilling998877665544332211"
  );
  const [description, setDescription] = useState("Pago a proveedor");
  const [spentPeriodAda, setSpentPeriodAda] = useState<number>(
    vault.kind === "smart_account" ? 220 : 4500
  );
  const [minutesSinceLast, setMinutesSinceLast] = useState<number>(75);
  const [protocolPaused, setProtocolPaused] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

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

  const firstFailure = report.checks.find((c) => !c.passed);
  const mode = liveMode(walletSession, vault.id);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!report.allPassed) return;

    setSubmitting(true);
    try {
      const signer = walletSession?.paymentKeyHash ?? vault.members[0]?.key_hash;
      const deployment = getVaultDeployment(vault.id);
      // Live: a real vault spend from the off-chain builder, signed by the proposer.
      const live =
        walletSession && deployment && !liveBlocker(walletSession) && kind === "spend"
          ? await liveSpend(walletSession, deployment, {
              address: recipient.trim(),
              lovelace: BigInt(report.amountLovelace),
            })
          : null;
      await onCreateProposal(vault.id, {
        kind,
        description: description.trim() || "Transferencia desde bóveda",
        recipient: recipient.trim(),
        amount_lovelace: Number(report.amountLovelace),
        fee_lovelace: Number(live?.fee ?? report.protocolFeeLovelace),
        // Demo: a placeholder body; it is never submitted (no vault deployment here).
        tx_cbor: live?.txCbor ?? `84a40081825820${Date.now().toString(16).padStart(64, "0").slice(0, 64)}0001`,
        signer_key_hash: signer,
        created_by: walletSession?.name ?? vault.members[0]?.alias ?? "Operador",
      });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Enviar fondos"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="sheet-card" onSubmit={handleSubmit}>
        <div className="row-between">
          <div>
            <h2>Enviar desde {vault.name}</h2>
            <span className="field-hint">
              Disponible: {vaultBalanceAda.toLocaleString("en-US", { minimumFractionDigits: 2 })} ADA
            </span>
          </div>
          <button
            type="button"
            className="icon-circle-btn"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <IconX size={14} />
          </button>
        </div>

        {/* Clean Amount Input */}
        <div className="field">
          <label htmlFor="sendAmount">Monto (ADA)</label>
          <input
            id="sendAmount"
            type="number"
            min={0}
            step="any"
            className="input amount-input"
            value={amountAda}
            onChange={(e) => setAmountAda(Number(e.target.value) || 0)}
            required
          />
        </div>

        {/* Instant 1-line Pre-Flight Verdict */}
        <div className={`note-box ${report.allPassed ? "ok" : "danger"}`}>
          <div className="row-between">
            <span className="row-wrap" style={{ gap: 6, fontWeight: 600 }}>
              {report.allPassed ? <IconCheck size={14} /> : <IconX size={14} />}
              {report.allPassed
                ? `Aprobado por ${report.checks.length} reglas on-chain`
                : firstFailure?.rule ?? "Bloqueado por regla"}
            </span>
            <span className="tabular" style={{ fontSize: 12 }}>
              Fee {formatAdaCompact(report.protocolFeeLovelace)}
            </span>
          </div>
          {!report.allPassed && firstFailure && (
            <div style={{ marginTop: 4, fontSize: 12 }}>{firstFailure.detail}</div>
          )}
        </div>

        <div className="field">
          <label htmlFor="sendRecipient">Destinatario</label>
          <input
            id="sendRecipient"
            className="input mono"
            style={{ fontSize: 12 }}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="addr_test1..."
            required
          />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="sendDesc">Concepto</label>
            <input
              id="sendDesc"
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="sendKind">Tipo</label>
            <select
              id="sendKind"
              className="select"
              value={kind}
              onChange={(e) => setKind(e.target.value as ProposalKind)}
            >
              <option value="spend">Pago directo</option>
              <option value="payroll">Nómina Vesting</option>
              <option value="escrow">Milestone Escrow</option>
            </select>
          </div>
        </div>

        {/* Collapsible Pre-Flight Rules Breakdown & Simulation Controls */}
        <details className="tech-details">
          <summary>
            <span>Simulador Pre-Flight ({report.checks.length} reglas withdraw-0)</span>
            <IconChevronDown size={14} />
          </summary>
          <div className="tech-details-body">
            <div className="stack-xs">
              {report.checks.map((c) => (
                <div key={c.script} className={`rule-row ${c.passed ? "" : "fail"}`}>
                  <div className="stack-xs" style={{ gap: 1 }}>
                    <strong>{c.rule}</strong>
                    <span className="field-hint">{c.detail}</span>
                  </div>
                  <span className={`pill ${c.passed ? "ok" : "danger"}`}>
                    {c.passed ? "OK" : "FAIL"}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid-2" style={{ paddingTop: 6, borderTop: "1px solid var(--border)" }}>
              <div className="field">
                <label htmlFor="simPeriod">Gastado período (ADA)</label>
                <input
                  id="simPeriod"
                  type="number"
                  min={0}
                  className="input tabular"
                  value={spentPeriodAda}
                  onChange={(e) => setSpentPeriodAda(Number(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label htmlFor="simCool">Minutos último gasto</label>
                <input
                  id="simCool"
                  type="number"
                  min={0}
                  className="input tabular"
                  value={minutesSinceLast}
                  onChange={(e) => setMinutesSinceLast(Number(e.target.value) || 0)}
                />
              </div>
            </div>

            <label className="row-wrap" style={{ fontSize: 12.5, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={protocolPaused}
                onChange={(e) => setProtocolPaused(e.target.checked)}
              />
              <span>Simular protocolo pausado (pause_protocol = True)</span>
            </label>
          </div>
        </details>

        <p className={`mode-line${mode.live ? " live" : ""}`}>{mode.text}</p>
        {error && <div className="note-box danger">{error}</div>}

        <div className="row-between">
          <div className="stack-xs" style={{ gap: 1 }}>
            <span className="field-hint">Total con fee</span>
            <strong className="tabular">{formatAdaCompact(report.totalVaultOutflowLovelace)}</strong>
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!report.allPassed || submitting}
          >
            <IconSend size={14} />
            {submitting
              ? "Creando..."
              : vault.threshold > 1
                ? `Proponer (1/${vault.threshold})`
                : "Confirmar envío"}
          </button>
        </div>
      </form>
    </div>
  );
}

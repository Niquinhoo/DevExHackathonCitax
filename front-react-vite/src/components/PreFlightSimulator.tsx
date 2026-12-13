import { useEffect, useMemo, useState } from "react";
import type { CreateProposalPayload, ProposalKind, Vault } from "../lib/api";
import { formatAdaCompact, shortHash, simulatePreFlight } from "../lib/citaxProtocol";
import { detectAddressPoisoning, type KnownAddressEntry } from "../lib/exportCsv";
import {
  errorMessage,
  getVaultDeployment,
  liveBlocker,
  liveMode,
  liveSpend,
  readVaultSpendState,
} from "../lib/citax";
import type { ConnectedWalletSession } from "../lib/wallet";
import { tr, useLang } from "../lib/i18n";
import { IconCheck, IconChevronDown, IconSend, IconShield, IconX } from "./Icons";

interface PreFlightSimulatorProps {
  vault: Vault;
  vaultBalanceAda: number;
  walletSession: ConnectedWalletSession | null;
  /** On-chain ProtocolSettings `paused` flag. */
  protocolPaused: boolean;
  onCreateProposal: (vaultId: string, payload: CreateProposalPayload) => Promise<void>;
  onClose: () => void;
}

export function PreFlightSimulator({
  vault,
  vaultBalanceAda,
  walletSession,
  protocolPaused: pausedOnChain,
  onCreateProposal,
  onClose,
}: PreFlightSimulatorProps) {
  const lang = useLang();
  const mode = liveMode(walletSession, vault.id);
  const [kind, setKind] = useState<ProposalKind>("spend");
  const [amountAda, setAmountAda] = useState<number>(
    vault.kind === "smart_account" ? 15 : 25
  );
  const [recipient, setRecipient] = useState(
    vault.rules.allow_list?.[0] ?? "addr_test1qzdemetercloudbilling998877665544332211"
  );
  const [description, setDescription] = useState(
    lang === "en" ? "Vendor invoice payment" : "Pago a proveedor"
  );
  // Live vaults start from 0 and load their real counters below; demo keeps sample values.
  const [spentPeriodAda, setSpentPeriodAda] = useState<number>(
    mode.live ? 0 : vault.kind === "smart_account" ? 220 : 4500
  );
  const [minutesSinceLast, setMinutesSinceLast] = useState<number>(75);
  const [protocolPaused, setProtocolPaused] = useState<boolean>(pausedOnChain);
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

  const poisoningWarning = useMemo(() => {
    const known: KnownAddressEntry[] = [
      { label: `${tr(lang, "Bóveda", "Vault")} (${vault.name})`, address: vault.wallet_address },
      ...(vault.rules.allow_list ?? []).map((addr, idx) => ({
        label: `Allowlist #${idx + 1}`,
        address: addr,
      })),
    ];
    if (walletSession?.changeAddress) {
      known.push({ label: `${tr(lang, "Tu wallet", "Your wallet")} (${walletSession.name})`, address: walletSession.changeAddress });
    }
    return detectAddressPoisoning(recipient, known);
  }, [recipient, vault.name, vault.wallet_address, vault.rules.allow_list, walletSession, lang]);

  useEffect(() => {
    const deployment = mode.live ? getVaultDeployment(vault.id) : null;
    if (!deployment) return;
    let active = true;
    readVaultSpendState(deployment)
      .then(({ spentInPeriodLovelace, lastSpendUntilMs }) => {
        if (!active) return;
        setSpentPeriodAda(spentInPeriodLovelace / 1_000_000);
        if (lastSpendUntilMs) setMinutesSinceLast(Math.max(0, Math.floor((Date.now() - lastSpendUntilMs) / 60_000)));
      })
      .catch((err: unknown) => {
        if (active) setError(
            `${tr(lang, "No se pudo leer el estado on-chain de la bóveda", "Could not read the vault on-chain state")}: ${errorMessage(err)}`,
          );
      });
    return () => {
      active = false;
    };
  }, [mode.live, vault.id, lang]);

  // `force` skips the Pre-Flight verdict (live attack demo): the off-chain builder and the
  // on-chain withdraw-0 rules must then reject the spend themselves.
  async function submit(force: boolean) {
    setError("");
    if (!report.allPassed && !force) return;
    if (!walletSession) {
      setError(
        tr(
          lang,
          "Conectá una wallet CIP-30 (Lace / Eternl) en Preprod para firmar y proponer on-chain.",
          "Connect a Preprod CIP-30 wallet (Lace / Eternl) to sign and propose on-chain.",
        ),
      );
      return;
    }

    setSubmitting(true);
    try {
      const signer = walletSession?.paymentKeyHash ?? vault.members[0]?.key_hash;
      const deployment = getVaultDeployment(vault.id);
      const canGoLive = walletSession && deployment && !liveBlocker(walletSession);
      if (canGoLive && kind !== "spend") {
        throw new Error(
          tr(
            lang,
            "En modo real, la nómina y el escrow se crean desde la pestaña Pagos (bloquean fondos en su contrato).",
            "In live mode, payroll and escrow are created from the Payments tab (they lock funds in their own contract).",
          ),
        );
      }
      // Live: a real vault spend from the off-chain builder, signed by the proposer.
      const live =
        canGoLive
          ? await liveSpend(walletSession, deployment, {
              address: recipient.trim(),
              lovelace: BigInt(report.amountLovelace),
            })
          : null;
      await onCreateProposal(vault.id, {
        kind,
        description: description.trim() || tr(lang, "Transferencia desde bóveda", "Transfer from vault"),
        recipient: recipient.trim(),
        amount_lovelace: Number(report.amountLovelace),
        fee_lovelace: Number(live?.fee ?? report.protocolFeeLovelace),
        // Demo: a placeholder body; it is never submitted (no vault deployment here).
        tx_cbor: live?.txCbor ?? `84a40081825820${Date.now().toString(16).padStart(64, "0").slice(0, 64)}0001`,
        signer_key_hash: signer,
        created_by: walletSession?.name ?? vault.members[0]?.alias ?? tr(lang, "Operador", "Operator"),
      });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void submit(false);
  }

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, "Enviar fondos", "Send funds")}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="sheet-card" onSubmit={handleSubmit}>
        <div className="row-between">
          <div>
            <h2>
              {tr(lang, "Enviar desde", "Send from")} {vault.name}
            </h2>
            <span className="field-hint">
              {tr(lang, "Disponible", "Available")}:{" "}
              {vaultBalanceAda.toLocaleString("en-US", { minimumFractionDigits: 2 })} ADA
            </span>
          </div>
          <button
            type="button"
            className="icon-circle-btn"
            onClick={onClose}
            aria-label={tr(lang, "Cerrar", "Close")}
          >
            <IconX size={14} />
          </button>
        </div>

        {/* Clean Amount Input */}
        <div className="field">
          <label htmlFor="sendAmount">{tr(lang, "Monto (ADA)", "Amount (ADA)")}</label>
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
                ? tr(
                    lang,
                    `Aprobado por ${report.checks.length} reglas on-chain`,
                    `Approved by ${report.checks.length} on-chain rules`,
                  )
                : firstFailure?.rule ?? tr(lang, "Bloqueado por regla", "Blocked by rule")}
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
          <label htmlFor="sendRecipient">{tr(lang, "Destinatario", "Recipient")}</label>
          <input
            id="sendRecipient"
            className="input mono"
            style={{ fontSize: 12 }}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder="addr_test1..."
            required
          />
          {poisoningWarning && (
            <div className="note-box danger" role="alert" style={{ marginTop: 6 }}>
              <div className="row-wrap" style={{ gap: 6, fontWeight: 600 }}>
                <IconShield size={14} />
                {tr(lang, "Posible address poisoning detectado", "Possible address poisoning detected")}
              </div>
              <div style={{ marginTop: 4, fontSize: 12 }}>
                {tr(lang, "Esta dirección comparte prefijo", "This address shares its prefix")} ({poisoningWarning.sharedPrefix}{" "}
                chars) {tr(lang, "y sufijo", "and suffix")} ({poisoningWarning.sharedSuffix} chars){" "}
                {tr(lang, "con", "with")} <strong>{poisoningWarning.matchedLabel}</strong> (
                <span className="mono">{shortHash(poisoningWarning.matchedAddress, 14, 6)}</span>),{" "}
                {tr(
                  lang,
                  "pero difiere en el medio. Verificá cada carácter antes de firmar.",
                  "but differs in the middle. Check every character before signing.",
                )}
              </div>
            </div>
          )}
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="sendDesc">{tr(lang, "Concepto", "Memo")}</label>
            <input
              id="sendDesc"
              className="input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="sendKind">{tr(lang, "Tipo", "Type")}</label>
            <select
              id="sendKind"
              className="select"
              value={kind}
              onChange={(e) => setKind(e.target.value as ProposalKind)}
            >
              <option value="spend">{tr(lang, "Pago directo", "Direct payment")}</option>
              <option value="payroll">{tr(lang, "Nómina Vesting", "Vesting Payroll")}</option>
              <option value="escrow">Milestone Escrow</option>
            </select>
          </div>
        </div>

        {/* Collapsible Pre-Flight Rules Breakdown & Simulation Controls */}
        <details className="tech-details">
          <summary>
            <span>
              {tr(
                lang,
                `Simulador Pre-Flight (${report.checks.length} reglas withdraw-0)`,
                `Pre-Flight Simulator (${report.checks.length} withdraw-0 rules)`,
              )}
            </span>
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
                <label htmlFor="simPeriod">
                  {tr(lang, "Gastado período (ADA)", "Spent in period (ADA)")}
                </label>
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
                <label htmlFor="simCool">
                  {tr(lang, "Minutos último gasto", "Minutes since last spend")}
                </label>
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
              <span>
                {tr(
                  lang,
                  "Simular protocolo pausado (pause_protocol = True)",
                  "Simulate paused protocol (pause_protocol = True)",
                )}
              </span>
            </label>
          </div>
        </details>

        <p className={`mode-line${mode.live ? " live" : ""}`}>
          {mode.live
            ? mode.text
            : tr(
                lang,
                "Modo demo: Conectá una wallet CIP-30 para firmar.",
                "Read-only preview: Connect a Preprod CIP-30 wallet to sign.",
              )}
        </p>
        {error && <div className="note-box danger">{error}</div>}

        {mode.live && !report.allPassed && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={submitting}
            onClick={() => void submit(true)}
          >
            {tr(
              lang,
              "Intentar igual (demo de ataque: lo rechaza la cadena)",
              "Attempt anyway (attack demo: rejected on-chain)",
            )}
          </button>
        )}

        <div className="row-between">
          <div className="stack-xs" style={{ gap: 1 }}>
            <span className="field-hint">{tr(lang, "Total con fee", "Total incl. fee")}</span>
            <strong className="tabular">{formatAdaCompact(report.totalVaultOutflowLovelace)}</strong>
          </div>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!report.allPassed || submitting || !walletSession}
            title={
              !walletSession
                ? tr(
                    lang,
                    "Conectá Lace o Eternl en Preprod para firmar on-chain",
                    "Connect Lace or Eternl on Preprod to sign on-chain",
                  )
                : undefined
            }
          >
            <IconSend size={14} />
            {submitting
              ? tr(lang, "Creando...", "Creating...")
              : !walletSession
                ? tr(lang, "Conectá wallet para firmar", "Connect wallet to sign")
                : vault.threshold > 1
                  ? `${tr(lang, "Proponer", "Propose")} (1/${vault.threshold})`
                  : tr(lang, "Confirmar envío", "Confirm spend")}
          </button>
        </div>
      </form>
    </div>
  );
}

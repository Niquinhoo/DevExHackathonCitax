import { useState } from "react";
import { cardanoscanTxUrl } from "../config";
import type { Proposal, ProposalStatus, Vault } from "../lib/api";
import { formatAdaCompact, formatDateTime, shortHash } from "../lib/citaxProtocol";
import { errorMessage, isRealTx, requiredSigners } from "../lib/citax";
import { signTxCbor, submitSignedTx, type ConnectedWalletSession } from "../lib/wallet";
import { IconCheck, IconChevronDown, IconExternal, IconKey } from "./Icons";

interface ProposalsInboxProps {
  vault: Vault;
  proposals: Proposal[];
  walletSession: ConnectedWalletSession | null;
  onSignProposal: (proposalId: string, signerKeyHash: string, txCbor: string) => Promise<void>;
  onSubmitProposal: (proposalId: string, txHash: string) => Promise<void>;
}

const STATUS_LABELS: Record<ProposalStatus, string> = {
  pending: "Pendiente",
  ready: "Lista",
  submitted: "Enviada",
  expired: "Expirada",
};

export function ProposalsInbox({
  vault,
  proposals,
  walletSession,
  onSignProposal,
  onSubmitProposal,
}: ProposalsInboxProps) {
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; ok: boolean; msg: string } | null>(null);

  const vaultProposals = proposals.filter((p) => p.vault_id === vault.id);
  const visible =
    filter === "open"
      ? vaultProposals.filter((p) => p.status === "pending" || p.status === "ready")
      : vaultProposals;

  function aliasFor(keyHash: string): string {
    const found = vault.members.find((m) => m.key_hash.toLowerCase() === keyHash.toLowerCase());
    return found ? found.alias : shortHash(keyHash, 8, 6);
  }

  function nextUnsignedMember(p: Proposal): string | null {
    if (walletSession) {
      const isMember = vault.members.some(
        (m) => m.key_hash.toLowerCase() === walletSession.paymentKeyHash.toLowerCase()
      );
      const alreadySigned = p.signed_by.some(
        (s) => s.toLowerCase() === walletSession.paymentKeyHash.toLowerCase()
      );
      if (isMember && !alreadySigned) return walletSession.paymentKeyHash;
    }
    const candidate = vault.members.find(
      (m) => !p.signed_by.some((s) => s.toLowerCase() === m.key_hash.toLowerCase())
    );
    return candidate ? candidate.key_hash : null;
  }

  async function handleSign(p: Proposal) {
    setFeedback(null);
    const signerHash = nextUnsignedMember(p);
    if (!signerHash) return;

    setBusyId(p.id);
    try {
      if (!walletSession) {
        throw new Error("Conectá una wallet CIP-30 (Lace / Eternl) en Preprod para firmar propuestas.");
      }
      // A proposal built by the off-chain builders holds a real transaction to sign.
      const live = isRealTx(p.tx_cbor);
      const walletIsSigner =
        walletSession.paymentKeyHash.toLowerCase() === signerHash.toLowerCase();
      if (live && !walletIsSigner) {
        throw new Error(`Conectá la wallet de ${aliasFor(signerHash)} para firmar esta transacción.`);
      }
      // The builder fixed which members sign; another member's signature would not count.
      const required = live ? requiredSigners(p.tx_cbor) : [];
      if (live && !required.includes(signerHash.toLowerCase())) {
        const pending = required.filter((k) => !p.signed_by.some((s) => s.toLowerCase() === k));
        throw new Error(
          `Esta transacción no requiere tu firma. Firmantes pendientes: ${pending.map(aliasFor).join(", ") || "ninguno"}.`,
        );
      }
      if (!live) {
        throw new Error("Esta propuesta es solo de referencia histórica y no contiene un CBOR firmable.");
      }
      const updatedCbor = await signTxCbor(walletSession.wallet, p.tx_cbor, true);
      await onSignProposal(p.id, signerHash, updatedCbor);
      setFeedback({ id: p.id, ok: true, msg: `Firmado por ${aliasFor(signerHash)}.` });
    } catch (err) {
      setFeedback({
        id: p.id,
        ok: false,
        msg: errorMessage(err),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitOnChain(p: Proposal) {
    setFeedback(null);
    setBusyId(p.id);
    try {
      const live = isRealTx(p.tx_cbor);
      if (!walletSession) {
        throw new Error("Conectá una wallet CIP-30 (Lace / Eternl) en Preprod para enviar la transacción.");
      }
      if (!live) {
        throw new Error("Esta propuesta es de solo lectura y no tiene un CBOR válido para enviar a Cardano.");
      }
      const txHash = await submitSignedTx(walletSession.wallet, p.tx_cbor);
      await onSubmitProposal(p.id, txHash);
      // Submitted proposals leave the "open" list; show history so the explorer link stays visible.
      setFilter("all");
      setFeedback({ id: p.id, ok: true, msg: "Transacción enviada a Cardano." });
    } catch (err) {
      setFeedback({
        id: p.id,
        ok: false,
        msg: errorMessage(err),
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack-md">
      <div className="view-header">
        <div>
          <h1 className="view-title">Aprobaciones</h1>
          <span className="field-hint">
            {vault.name} · Quórum {vault.threshold} de {vault.members.length}
          </span>
        </div>

        <div className="row-wrap" style={{ gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${filter === "open" ? "btn-primary" : ""}`}
            onClick={() => setFilter("open")}
          >
            Pendientes
          </button>
          <button
            type="button"
            className={`btn btn-sm ${filter === "all" ? "btn-primary" : ""}`}
            onClick={() => setFilter("all")}
          >
            Historial ({vaultProposals.length})
          </button>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "36px 20px" }}>
          <strong style={{ display: "block", marginBottom: 4 }}>Todo al día</strong>
          <span className="field-hint">
            No hay propuestas pendientes en {vault.name}.
          </span>
        </div>
      ) : (
        <div className="stack-sm">
          {visible.map((p) => {
            const pct = Math.min(100, Math.round((p.signed_by.length / p.threshold) * 100));
            const nextSigner = nextUnsignedMember(p);
            const tone =
              p.status === "ready" || p.status === "submitted"
                ? "ok"
                : p.status === "expired"
                  ? "danger"
                  : "cobalt";

            return (
              <article key={p.id} className="card stack-sm">
                <div className="row-between">
                  <span className={`pill ${tone}`}>{STATUS_LABELS[p.status]}</span>
                  <strong className="tabular" style={{ fontSize: 18 }}>
                    {formatAdaCompact(p.amount_lovelace)}
                  </strong>
                </div>

                <div>
                  <strong style={{ fontSize: 15, display: "block" }}>{p.description}</strong>
                  <span className="field-hint">
                    Para <code className="mono">{shortHash(p.recipient, 12, 8)}</code> · Fee{" "}
                    {formatAdaCompact(p.fee_lovelace)}
                  </span>
                </div>

                {p.recipients && p.recipients.length > 0 && (
                  <div
                    style={{
                      padding: "8px 10px",
                      borderRadius: 10,
                      background: "var(--surface-soft, #f3f7fc)",
                      fontSize: 12.5,
                    }}
                  >
                    <strong style={{ display: "block", marginBottom: 4 }}>
                      Desglose atómico · {p.recipients.length} destinatarios (1 sola firma)
                    </strong>
                    <div className="stack-xs" style={{ display: "grid", gap: 4 }}>
                      {p.recipients.map((r, idx) => (
                        <div key={`${p.id}-r-${idx}`} className="row-between">
                          <span>
                            {r.alias || `Destinatario #${idx + 1}`}{" "}
                            <code className="mono" style={{ fontSize: 11 }}>
                              {shortHash(r.address, 8, 6)}
                            </code>
                          </span>
                          <strong className="tabular">{formatAdaCompact(r.amount_lovelace)}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="stack-xs">
                  <div className="row-between" style={{ fontSize: 12 }}>
                    <span className="field-hint">
                      Firmas: <strong>{p.signed_by.length}/{p.threshold}</strong>
                    </span>
                    <span className="field-hint">
                      Vence {formatDateTime(p.expires_at_ms)}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="row-wrap" style={{ gap: 6, marginTop: 2 }}>
                    {vault.members.map((m) => {
                      const signed = p.signed_by.some(
                        (s) => s.toLowerCase() === m.key_hash.toLowerCase()
                      );
                      return (
                        <span key={m.key_hash} className={`pill ${signed ? "ok" : ""}`}>
                          {signed && <IconCheck size={11} />}
                          {m.alias}
                        </span>
                      );
                    })}
                  </div>
                </div>

                <div className="row-between" style={{ paddingTop: 6 }}>
                  {p.tx_hash ? (
                    <a
                      className="btn btn-sm"
                      href={cardanoscanTxUrl(p.tx_hash)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Ver en Cardanoscan <IconExternal size={12} />
                    </a>
                  ) : (
                    <span />
                  )}

                  <div className="row-wrap" style={{ gap: 8 }}>
                    {p.status === "pending" && nextSigner && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === p.id}
                        onClick={() => void handleSign(p)}
                      >
                        <IconKey size={13} />
                        {busyId === p.id
                          ? "Firmando..."
                          : walletSession
                            ? "Firmar"
                            : `Firmar (${aliasFor(nextSigner)})`}
                      </button>
                    )}

                    {p.status === "ready" && (
                      <button
                        type="button"
                        className="btn btn-ink btn-sm"
                        disabled={busyId === p.id}
                        onClick={() => void handleSubmitOnChain(p)}
                      >
                        <IconExternal size={13} />
                        {busyId === p.id ? "Enviando..." : "Enviar a Cardano"}
                      </button>
                    )}
                  </div>
                </div>

                <details className="tech-details">
                  <summary>
                    <span>Ver detalle técnico (CBOR)</span>
                    <IconChevronDown size={13} />
                  </summary>
                  <div className="tech-details-body">
                    <div className="code-panel">
                      <div className="code-body">
                        <div className="code-kv">
                          <span className="code-k">proposal_id</span>
                          <span className="code-v">{p.id}</span>
                          <span className="code-k">tx_cbor</span>
                          <span className="code-v">{shortHash(p.tx_cbor, 28, 12)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </details>

                {feedback && feedback.id === p.id && (
                  <div className={`note-box ${feedback.ok ? "ok" : "danger"}`}>{feedback.msg}</div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

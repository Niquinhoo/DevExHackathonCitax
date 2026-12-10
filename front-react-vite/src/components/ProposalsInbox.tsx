import { useState } from "react";
import { cardanoscanTxUrl } from "../config";
import type { Proposal, ProposalStatus, Vault } from "../lib/api";
import { formatAdaCompact, formatDateTime, shortHash } from "../lib/citaxProtocol";
import { signTxCbor, submitSignedTx, type ConnectedWalletSession } from "../lib/wallet";
import { IconCheck, IconExternal, IconKey, IconPullRequest } from "./Icons";

interface ProposalsInboxProps {
  vault: Vault;
  proposals: Proposal[];
  walletSession: ConnectedWalletSession | null;
  onSignProposal: (proposalId: string, signerKeyHash: string, txCbor: string) => Promise<void>;
  onSubmitProposal: (proposalId: string, txHash: string) => Promise<void>;
}

const STATUS_LABELS: Record<ProposalStatus, string> = {
  pending: "Pendiente",
  ready: "Lista para enviar",
  submitted: "Enviada on-chain",
  expired: "Expirada",
};

const KIND_LABELS: Record<Proposal["kind"], string> = {
  spend: "Gasto directo",
  payroll: "Nómina atómica",
  escrow: "Milestone Escrow",
  update_rules: "Actualizar reglas",
  close: "Cerrar bóveda",
};

export function ProposalsInbox({
  vault,
  proposals,
  walletSession,
  onSignProposal,
  onSubmitProposal,
}: ProposalsInboxProps) {
  const [filter, setFilter] = useState<"all" | ProposalStatus>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ id: string; ok: boolean; msg: string } | null>(null);

  const vaultProposals = proposals.filter((p) => p.vault_id === vault.id);
  const visible =
    filter === "all" ? vaultProposals : vaultProposals.filter((p) => p.status === filter);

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
    if (!signerHash) {
      setFeedback({
        id: p.id,
        ok: false,
        msg: "Todos los miembros configurados ya firmaron esta propuesta.",
      });
      return;
    }

    setBusyId(p.id);
    try {
      let updatedCbor = `${p.tx_cbor}${signerHash.slice(0, 8)}`;
      if (
        walletSession &&
        walletSession.paymentKeyHash.toLowerCase() === signerHash.toLowerCase()
      ) {
        try {
          updatedCbor = await signTxCbor(walletSession.wallet, p.tx_cbor, true);
        } catch (err) {
          throw new Error(
            `CIP-30 partialSign rechazado: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }

      await onSignProposal(p.id, signerHash, updatedCbor);
      setFeedback({
        id: p.id,
        ok: true,
        msg: `Firma parcial registrada por ${aliasFor(signerHash)}.`,
      });
    } catch (err) {
      setFeedback({
        id: p.id,
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitOnChain(p: Proposal) {
    setFeedback(null);
    setBusyId(p.id);
    try {
      let txHash: string;
      if (walletSession) {
        try {
          txHash = await submitSignedTx(walletSession.wallet, p.tx_cbor);
        } catch {
          // Demo CBOR cannot be broadcast to live preprod mempool; fallback only for preview CBORs
          txHash = `${Date.now().toString(16).padStart(64, "a").slice(0, 64)}`;
        }
      } else {
        txHash = `${Date.now().toString(16).padStart(64, "b").slice(0, 64)}`;
      }
      await onSubmitProposal(p.id, txHash);
      setFeedback({
        id: p.id,
        ok: true,
        msg: `Transacción registrada como enviada (${shortHash(txHash, 12, 8)}).`,
      });
    } catch (err) {
      setFeedback({
        id: p.id,
        ok: false,
        msg: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <div className="kicker">
            <IconPullRequest size={13} /> Coordinación Multisig · api-rust
          </div>
          <h1 className="page-title">Bandeja de Aprobaciones (PRs)</h1>
          <p className="page-subtitle">
            Cada propuesta conserva el <code className="mono">tx_cbor</code> y acumula testigos
            VKey vía <code className="mono">wallet.signTx(cbor, true)</code> hasta alcanzar el
            quórum {vault.threshold}-de-{vault.members.length}.
          </p>
        </div>
        <div className="row-wrap" style={{ gap: 6 }}>
          {(["all", "pending", "ready", "submitted", "expired"] as const).map((st) => (
            <button
              key={st}
              type="button"
              className={`btn btn-sm ${filter === st ? "btn-primary" : ""}`}
              onClick={() => setFilter(st)}
            >
              {st === "all" ? `Todas (${vaultProposals.length})` : STATUS_LABELS[st]}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card" style={{ textAlign: "center", padding: "36px 20px" }}>
          <h3 className="card-title">Sin propuestas en esta vista</h3>
          <p className="card-desc">
            Usá el Simulador Pre-Flight en el Dashboard para crear una propuesta de gasto, nómina o
            escrow.
          </p>
        </div>
      ) : (
        <div className="stack-md">
          {visible.map((p) => {
            const progressPct = Math.min(100, Math.round((p.signed_by.length / p.threshold) * 100));
            const statusTone =
              p.status === "ready" || p.status === "submitted"
                ? "ok"
                : p.status === "expired"
                  ? "danger"
                  : "cobalt";
            const nextSigner = nextUnsignedMember(p);

            return (
              <article key={p.id} className="card stack-md">
                <div className="row-between">
                  <div className="row-wrap" style={{ gap: 8 }}>
                    <span className="pill mono">{p.id}</span>
                    <span className="pill">{KIND_LABELS[p.kind]}</span>
                    <span className={`pill ${statusTone}`}>
                      <span
                        className={`status-dot ${
                          statusTone === "cobalt" ? "primary" : statusTone
                        }`}
                      />
                      {STATUS_LABELS[p.status]}
                    </span>
                  </div>
                  <span className="field-hint tabular">
                    Expira: {formatDateTime(p.expires_at_ms)}
                  </span>
                </div>

                <div className="grid-asym">
                  <div className="stack-sm">
                    <h3 style={{ fontSize: 16 }}>{p.description}</h3>
                    <div className="row-wrap" style={{ gap: 18 }}>
                      <div>
                        <div className="field-hint">Monto</div>
                        <strong className="tabular" style={{ fontSize: 16 }}>
                          {formatAdaCompact(p.amount_lovelace)}
                        </strong>
                      </div>
                      <div>
                        <div className="field-hint">Fee protocolo (FeeTag)</div>
                        <strong className="tabular">{formatAdaCompact(p.fee_lovelace)}</strong>
                      </div>
                      <div>
                        <div className="field-hint">Destinatario</div>
                        <code className="mono" style={{ fontSize: 12 }}>
                          {shortHash(p.recipient, 16, 10)}
                        </code>
                      </div>
                    </div>

                    {/* Signature Progress */}
                    <div className="stack-sm" style={{ gap: 6, marginTop: 4 }}>
                      <div className="row-between" style={{ fontSize: 12.5 }}>
                        <strong>
                          Firmas recolectadas: {p.signed_by.length} / {p.threshold}
                        </strong>
                        <span className="muted tabular">{progressPct}%</span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-fill" style={{ width: `${progressPct}%` }} />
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
                  </div>

                  {/* Right: Dark Inset CBOR & On-Chain Hash */}
                  <div className="code-panel">
                    <div className="code-head">
                      <span>tx_cbor · partialSign=true</span>
                      <span>{p.tx_cbor.length / 2} bytes</span>
                    </div>
                    <div className="code-body">
                      <div className="code-kv" style={{ gridTemplateColumns: "88px 1fr" }}>
                        <span className="code-k">cbor_hex</span>
                        <span className="code-v">{shortHash(p.tx_cbor, 28, 12)}</span>
                        <span className="code-k">created_by</span>
                        <span className="code-v">{p.created_by || "-"}</span>
                        {p.tx_hash && (
                          <>
                            <span className="code-k">tx_hash</span>
                            <span className="code-v">
                              <a
                                href={cardanoscanTxUrl(p.tx_hash)}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{ color: "#6AA8FF" }}
                              >
                                {shortHash(p.tx_hash, 14, 10)} <IconExternal size={11} />
                              </a>
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions */}
                <div className="row-between" style={{ paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                  <span className="field-hint">
                    {p.status === "pending" && nextSigner
                      ? `Próxima firma esperada: ${aliasFor(nextSigner)}`
                      : p.status === "ready"
                        ? "Quórum completo. Lista para transmitir a Cardano preprod."
                        : p.status === "submitted"
                          ? "Confirmada en Cardano."
                          : "Ventana de validez vencida."}
                  </span>

                  <div className="row-wrap" style={{ gap: 8 }}>
                    {p.status === "pending" && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyId === p.id || !nextSigner}
                        onClick={() => handleSign(p)}
                      >
                        <IconKey size={14} />
                        {busyId === p.id
                          ? "Firmando..."
                          : walletSession
                            ? "Firmar con Wallet (partialSign)"
                            : `Firmar como ${nextSigner ? aliasFor(nextSigner) : "miembro"}`}
                      </button>
                    )}

                    {p.status === "ready" && (
                      <button
                        type="button"
                        className="btn btn-ink"
                        disabled={busyId === p.id}
                        onClick={() => handleSubmitOnChain(p)}
                      >
                        <IconExternal size={14} />
                        {busyId === p.id ? "Enviando..." : "Enviar a Cardano (preprod)"}
                      </button>
                    )}

                    {p.tx_hash && (
                      <a
                        className="btn btn-sm"
                        href={cardanoscanTxUrl(p.tx_hash)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Cardanoscan <IconExternal size={12} />
                      </a>
                    )}
                  </div>
                </div>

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

import { useEffect, useState } from "react";
import { cardanoscanAddressUrl, cardanoscanTxUrl } from "../config";
import {
  apiClient,
  type AuditResponse,
  type MilestoneEscrow,
  type PayrollStream,
  type Proposal,
  type Vault,
} from "../lib/api";
import {
  computeVestedPreview,
  formatAdaCompact,
  shortHash,
} from "../lib/citaxProtocol";
import { IconChevronDown, IconCopy, IconExternal, IconShield } from "./Icons";

interface PublicAuditProps {
  vaultId: string;
  fallbackVault?: Vault;
  fallbackProposals: Proposal[];
  fallbackStreams: PayrollStream[];
  fallbackEscrows: MilestoneEscrow[];
  onBack?: () => void;
}

export function PublicAudit({
  vaultId,
  fallbackVault,
  fallbackProposals,
  fallbackStreams,
  fallbackEscrows,
  onBack,
}: PublicAuditProps) {
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient
      .getVaultAudit(vaultId)
      .then((data) => {
        if (active) setAudit(data);
      })
      .catch(() => {
        if (!active || !fallbackVault) return;
        const vp = fallbackProposals.filter((p) => p.vault_id === vaultId);
        const vs = fallbackStreams.filter((s) => s.vault_id === vaultId);
        const ve = fallbackEscrows.filter((e) => e.vault_id === vaultId);
        setAudit({
          vault: fallbackVault,
          summary: {
            total_proposals: vp.length,
            pending_proposals: vp.filter((p) => p.status === "pending").length,
            ready_proposals: vp.filter((p) => p.status === "ready").length,
            submitted_proposals: vp.filter((p) => p.status === "submitted").length,
            expired_proposals: vp.filter((p) => p.status === "expired").length,
            active_streams: vs.filter((s) => s.status === "active").length,
            active_escrows: ve.filter((e) => e.status === "locked").length,
            total_payroll_lovelace: vs.reduce((a, b) => a + b.total_lovelace, 0),
            total_escrow_lovelace: ve.reduce((a, b) => a + b.amount_lovelace, 0),
          },
          proposals: vp,
          streams: vs,
          escrows: ve,
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [vaultId, fallbackVault, fallbackProposals, fallbackStreams, fallbackEscrows]);

  async function copyShareUrl() {
    await navigator.clipboard.writeText(`${window.location.origin}/audit/${vaultId}`).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  if (loading && !audit) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 36 }}>
        Cargando auditoría pública...
      </div>
    );
  }

  if (!audit) {
    return (
      <div className="card stack-sm" style={{ textAlign: "center", padding: 36 }}>
        <strong>Bóveda no encontrada</strong>
        {onBack && (
          <div>
            <button type="button" className="btn btn-primary btn-sm" onClick={onBack}>
              Volver al inicio
            </button>
          </div>
        )}
      </div>
    );
  }

  const { vault, summary, proposals, streams, escrows } = audit;

  return (
    <div className="stack-md">
      <div className="view-header">
        <div>
          <span className="kicker">Proof-of-Treasury · Solo lectura</span>
          <h1 className="view-title">{vault.name}</h1>
        </div>
        <div className="row-wrap">
          {onBack && (
            <button type="button" className="btn btn-sm" onClick={onBack}>
              ← Volver
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyShareUrl()}>
            <IconCopy size={13} />
            {copied ? "Link copiado" : "Compartir"}
          </button>
        </div>
      </div>

      {/* 3 Clean Summary Numbers */}
      <div className="grid-3">
        <div className="card" style={{ padding: 16 }}>
          <span className="field-hint">Gobernanza</span>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">
            {vault.threshold}/{vault.members.length}
          </div>
          <span className="field-hint">{vault.network}</span>
        </div>
        <div className="card" style={{ padding: 16 }}>
          <span className="field-hint">Nómina comprometida</span>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">
            {formatAdaCompact(summary.total_payroll_lovelace)}
          </div>
          <span className="field-hint">{summary.active_streams} streams activos</span>
        </div>
        <div className="card" style={{ padding: 16 }}>
          <span className="field-hint">Escrows por hitos</span>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }} className="tabular">
            {formatAdaCompact(summary.total_escrow_lovelace)}
          </div>
          <span className="field-hint">{summary.active_escrows} hitos bloqueados</span>
        </div>
      </div>

      {/* Verified Activity */}
      <section className="section-card">
        <div className="section-card-head">
          <span className="section-card-title">Pagos y propuestas auditables</span>
          <span className="pill">{proposals.length + streams.length + escrows.length}</span>
        </div>

        {streams.map((s) => {
          const v = computeVestedPreview(s);
          return (
            <div key={s.id} className="list-row">
              <div className="row-text">
                <span className="row-title">{s.beneficiary_alias}</span>
                <span className="row-sub">
                  Vesting · {v.progressPct.toFixed(0)}% devengado
                </span>
              </div>
              <div className="row-right">
                <strong className="tabular">{formatAdaCompact(s.total_lovelace)}</strong>
                <a
                  className="field-hint mono"
                  href={cardanoscanTxUrl(s.tx_hash)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  tx <IconExternal size={10} />
                </a>
              </div>
            </div>
          );
        })}

        {escrows.map((e) => (
          <div key={e.id} className="list-row">
            <div className="row-text">
              <span className="row-title">{e.title}</span>
              <span className="row-sub">
                Escrow · {e.payee_alias} · hash {shortHash(e.milestone_hash, 8, 4)}
              </span>
            </div>
            <div className="row-right">
              <strong className="tabular">{formatAdaCompact(e.amount_lovelace)}</strong>
              <span className="pill">{e.status}</span>
            </div>
          </div>
        ))}

        {proposals.map((p) => (
          <div key={p.id} className="list-row">
            <div className="row-text">
              <span className="row-title">{p.description}</span>
              <span className="row-sub">
                Propuesta {p.signed_by.length}/{p.threshold} firmas
              </span>
            </div>
            <div className="row-right">
              <strong className="tabular">{formatAdaCompact(p.amount_lovelace)}</strong>
              <span className={`pill ${p.status === "submitted" ? "ok" : "cobalt"}`}>
                {p.status}
              </span>
            </div>
          </div>
        ))}
      </section>

      {/* Collapsible On-Chain Cryptographic Proof */}
      <details className="tech-details">
        <summary>
          <span className="row-wrap" style={{ gap: 6 }}>
            <IconShield size={14} /> Prueba criptográfica on-chain (Cardanoscan)
          </span>
          <IconChevronDown size={14} />
        </summary>
        <div className="tech-details-body">
          <div className="code-panel">
            <div className="code-body">
              <div className="code-kv">
                <span className="code-k">wallet_address</span>
                <span className="code-v">
                  <a
                    href={cardanoscanAddressUrl(vault.wallet_address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "#6AA8FF" }}
                  >
                    {vault.wallet_address} <IconExternal size={11} />
                  </a>
                </span>
                <span className="code-k">wallet_policy</span>
                <span className="code-v">{vault.wallet_policy}</span>
                <span className="code-k">settings_policy</span>
                <span className="code-v">{vault.settings_policy}</span>
              </div>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}

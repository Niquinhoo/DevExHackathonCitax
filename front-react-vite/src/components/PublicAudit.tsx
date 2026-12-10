import { useEffect, useState } from "react";
import { cardanoscanAddressUrl, cardanoscanTxUrl } from "../config";
import { apiClient, type AuditResponse, type MilestoneEscrow, type PayrollStream, type Proposal, type Vault } from "../lib/api";
import { computeVestedPreview, formatAdaCompact, formatDateTime, shortHash } from "../lib/citaxProtocol";
import { IconAudit, IconCopy, IconExternal, IconShield } from "./Icons";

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
        Cargando reporte público de transparencia...
      </div>
    );
  }

  if (!audit) {
    return (
      <div className="card stack-sm" style={{ textAlign: "center", padding: 36 }}>
        <h2 className="card-title">Bóveda no encontrada ({vaultId})</h2>
        <p className="card-desc">Verificá el ID de la bóveda o volvé al tablero principal.</p>
        {onBack && (
          <div style={{ marginTop: 8 }}>
            <button type="button" className="btn btn-primary" onClick={onBack}>
              Volver al Dashboard
            </button>
          </div>
        )}
      </div>
    );
  }

  const { vault, summary, proposals, streams, escrows } = audit;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <div className="kicker">
            <IconAudit size={13} /> Proof-of-Treasury · Portal Público de Solo Lectura
          </div>
          <h1 className="page-title">{vault.name}</h1>
          <p className="page-subtitle">
            Rendición de cuentas verificable en tiempo real para equipos de{" "}
            <strong>Project Catalyst</strong>, DAOs e inversores. Cero planillas manuales.
          </p>
        </div>

        <div className="row-wrap">
          {onBack && (
            <button type="button" className="btn" onClick={onBack}>
              ← Volver al panel
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={copyShareUrl}>
            <IconCopy size={14} />
            {copied ? "URL copiada" : "Compartir /audit"}
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid-4">
        <div className="metric-card">
          <span className="metric-label">Gobernanza</span>
          <div className="metric-value">
            {vault.threshold}-de-{vault.members.length}
          </div>
          <span className="metric-sub">
            {vault.kind === "treasury" ? "Main Treasury" : "Operating Smart Account"}
          </span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Nómina comprometida</span>
          <div className="metric-value">{formatAdaCompact(summary.total_payroll_lovelace)}</div>
          <span className="metric-sub">{summary.active_streams} streams Vesting activos</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Escrows por hitos</span>
          <div className="metric-value">{formatAdaCompact(summary.total_escrow_lovelace)}</div>
          <span className="metric-sub">{summary.active_escrows} hitos bloqueados</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Propuestas auditadas</span>
          <div className="metric-value">{summary.total_proposals}</div>
          <span className="metric-sub">
            {summary.submitted_proposals} confirmadas · {summary.pending_proposals + summary.ready_proposals} en cola
          </span>
        </div>
      </div>

      {/* Dark Inset Cryptographic Proof */}
      <div className="code-panel">
        <div className="code-head">
          <span>proof-of-treasury/{vault.id}.json</span>
          <span>Red: {vault.network}</span>
        </div>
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
            <span className="code-k">guardrails</span>
            <span className="code-v">
              fee={vault.rules.protocol_fee_bps ?? 50}bps
              {vault.rules.per_tx_limit_lovelace
                ? ` · max_tx=${formatAdaCompact(vault.rules.per_tx_limit_lovelace)}`
                : ""}
              {vault.rules.period_limit_lovelace
                ? ` · max_period=${formatAdaCompact(vault.rules.period_limit_lovelace)}`
                : ""}
              {vault.rules.cooldown_ms
                ? ` · cooldown=${Math.round(vault.rules.cooldown_ms / 60_000)}m`
                : ""}
            </span>
          </div>
        </div>
      </div>

      {/* Streams & Escrows Table */}
      <div className="grid-2">
        <div className="card stack-sm">
          <div className="row-wrap" style={{ gap: 6 }}>
            <IconShield size={15} style={{ color: "var(--primary)" }} />
            <h3 className="card-title" style={{ margin: 0 }}>
              Streams de Nómina ({streams.length})
            </h3>
          </div>
          {streams.length === 0 ? (
            <p className="card-desc">Sin streams registrados.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Beneficiario</th>
                    <th>Total</th>
                    <th>Devengado</th>
                    <th>Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {streams.map((s) => {
                    const v = computeVestedPreview(s);
                    return (
                      <tr key={s.id}>
                        <td>{s.beneficiary_alias}</td>
                        <td className="tabular">{formatAdaCompact(s.total_lovelace)}</td>
                        <td className="tabular">{v.progressPct.toFixed(1)}%</td>
                        <td className="mono">
                          <a
                            href={cardanoscanTxUrl(s.tx_hash)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {shortHash(s.tx_hash, 8, 4)}
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card stack-sm">
          <h3 className="card-title">Hitos en Escrow ({escrows.length})</h3>
          {escrows.length === 0 ? (
            <p className="card-desc">Sin hitos registrados.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Hito</th>
                    <th>Monto</th>
                    <th>Estado</th>
                    <th>Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {escrows.map((e) => (
                    <tr key={e.id}>
                      <td>{e.title}</td>
                      <td className="tabular">{formatAdaCompact(e.amount_lovelace)}</td>
                      <td>
                        <span className="pill">{e.status}</span>
                      </td>
                      <td className="mono">{shortHash(e.milestone_hash, 8, 4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Proposal Audit Trail */}
      <div className="card stack-sm">
        <h3 className="card-title">Historial de Propuestas Multisig ({proposals.length})</h3>
        {proposals.length === 0 ? (
          <p className="card-desc">Todavía no se registraron propuestas en esta bóveda.</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Concepto</th>
                  <th>Tipo</th>
                  <th>Monto</th>
                  <th>Firmas</th>
                  <th>Estado</th>
                  <th>Fecha</th>
                  <th>Tx</th>
                </tr>
              </thead>
              <tbody>
                {proposals.map((p) => (
                  <tr key={p.id}>
                    <td>{p.description}</td>
                    <td>{p.kind}</td>
                    <td className="tabular">{formatAdaCompact(p.amount_lovelace)}</td>
                    <td className="tabular">
                      {p.signed_by.length}/{p.threshold}
                    </td>
                    <td>
                      <span className={`pill ${p.status === "submitted" ? "ok" : "cobalt"}`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="tabular">{formatDateTime(p.created_at_ms)}</td>
                    <td className="mono">
                      {p.tx_hash ? (
                        <a
                          href={cardanoscanTxUrl(p.tx_hash)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {shortHash(p.tx_hash, 8, 4)}
                        </a>
                      ) : (
                        "-"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

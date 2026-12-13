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
  shortHash, statusLabel } from "../lib/citaxProtocol";
import { BrowserWallet } from "@meshsdk/core";
import { buildTreasuryAccountingCsv, downloadCsv } from "../lib/exportCsv";
import {
  buildCatalystPoaReport,
  downloadTextFile,
  formatCatalystPoaMarkdown,
  sha256Hex,
  signPoaHashWithCip8,
  type Cip8Attestation,
} from "../lib/catalystPoa";
import type { ConnectedWalletSession } from "../lib/wallet";
import { tr, useLang } from "../lib/i18n";
import { IconChevronDown, IconCopy, IconDownload, IconExternal, IconShield } from "./Icons";

interface PublicAuditProps {
  vaultId: string;
  fallbackVault?: Vault;
  fallbackProposals: Proposal[];
  fallbackStreams: PayrollStream[];
  fallbackEscrows: MilestoneEscrow[];
  walletSession?: ConnectedWalletSession | null;
  onBack?: () => void;
}

const VAULT_ID_ALIASES: Record<string, string> = {
  "main-treasury": "vault-citax-catalyst",
  "ai-agent-card": "vault-citax-agent-card",
};

export function PublicAudit({
  vaultId,
  fallbackVault,
  fallbackProposals,
  fallbackStreams,
  fallbackEscrows,
  walletSession,
  onBack,
}: PublicAuditProps) {
  const lang = useLang();
  const resolvedVaultId = VAULT_ID_ALIASES[vaultId] ?? vaultId;
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [poaHash, setPoaHash] = useState<string | null>(null);
  const [attestation, setAttestation] = useState<Cip8Attestation | null>(null);
  const [signingPoa, setSigningPoa] = useState(false);
  const [poaNotice, setPoaNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiClient
      .getVaultAudit(resolvedVaultId)
      .then((data) => {
        if (active) setAudit(data);
      })
      .catch(() => {
        if (!active || !fallbackVault) return;
        const vp = fallbackProposals.filter((p) => p.vault_id === resolvedVaultId);
        const vs = fallbackStreams.filter((s) => s.vault_id === resolvedVaultId);
        const ve = fallbackEscrows.filter((e) => e.vault_id === resolvedVaultId);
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
  }, [resolvedVaultId, fallbackVault, fallbackProposals, fallbackStreams, fallbackEscrows]);

  async function copyShareUrl() {
    await navigator.clipboard.writeText(`${window.location.origin}/audit/${vaultId}`).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  function handleExportCsv() {
    if (!audit) return;
    const csv = buildTreasuryAccountingCsv(
      audit.vault,
      audit.proposals,
      audit.streams,
      audit.escrows,
    );
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`citax-audit-${audit.vault.id}-${stamp}.csv`, csv);
  }

  async function ensurePoaSnapshot() {
    if (!audit) return null;
    const report = buildCatalystPoaReport(audit);
    const canonical = JSON.stringify(report, null, 2);
    const hash = await sha256Hex(canonical);
    setPoaHash(hash);
    return { report, hash };
  }

  async function handleExportPoa(format: "md" | "json") {
    const snap = await ensurePoaSnapshot();
    if (!snap) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === "md") {
      const md = formatCatalystPoaMarkdown(snap.report, snap.hash, attestation);
      downloadTextFile(
        `catalyst-poa-${snap.report.vault.id}-${stamp}.md`,
        md,
        "text/markdown;charset=utf-8",
      );
      setPoaNotice(
        tr(
          lang,
          "Reporte Catalyst PoA (.md) descargado listo para subir a Catalyst Milestones.",
          "Catalyst PoA report (.md) downloaded, ready to upload to Catalyst Milestones.",
        ),
      );
    } else {
      const bundle = JSON.stringify(
        { payloadHash: snap.hash, attestation: attestation ?? null, report: snap.report },
        null,
        2,
      );
      downloadTextFile(
        `catalyst-poa-${snap.report.vault.id}-${stamp}.json`,
        bundle,
        "application/json;charset=utf-8",
      );
      setPoaNotice(tr(lang, "Paquete Catalyst PoA (.json + SHA-256) descargado.", "Catalyst PoA package (.json + SHA-256) downloaded."));
    }
  }

  async function handleSignPoaCip8() {
    const snap = await ensurePoaSnapshot();
    if (!snap) return;
    setSigningPoa(true);
    setPoaNotice(null);
    try {
      let wallet = walletSession?.wallet;
      let address = walletSession?.changeAddress;
      if (!wallet || !address) {
        const installed = BrowserWallet.getInstalledWallets();
        if (installed.length === 0) {
          setPoaNotice(
            tr(
              lang,
              "Conectá una wallet CIP-30 (Lace / Eternl) para firmar el PoA con CIP-8.",
              "Connect a CIP-30 wallet (Lace / Eternl) to sign the PoA with CIP-8.",
            ),
          );
          return;
        }
        wallet = await BrowserWallet.enable(installed[0].id);
        address = await wallet.getChangeAddress();
      }
      const signed = await signPoaHashWithCip8(wallet, address, snap.hash);
      setAttestation(signed);
      setPoaNotice(
        tr(
          lang,
          "PoA firmado criptográficamente con CIP-8. Ya podés descargar .md o .json firmado.",
          "PoA cryptographically signed with CIP-8. You can now download the signed .md or .json.",
        ),
      );
    } catch (err) {
      setPoaNotice(
        `${tr(lang, "No se pudo firmar con CIP-8", "Could not sign with CIP-8")}: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setSigningPoa(false);
    }
  }

  if (loading && !audit) {
    return (
      <div className="card" style={{ textAlign: "center", padding: 36 }}>
        {tr(lang, "Cargando auditoría pública...", "Loading public audit...")}
      </div>
    );
  }

  if (!audit) {
    return (
      <div className="card stack-sm" style={{ textAlign: "center", padding: 36 }}>
        <strong>{tr(lang, "Bóveda no encontrada", "Vault not found")}</strong>
        {onBack && (
          <div>
            <button type="button" className="btn btn-primary btn-sm" onClick={onBack}>
              {tr(lang, "Volver al inicio", "Back to home")}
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
          <span className="kicker">
            {tr(lang, "Proof-of-Treasury · Solo lectura", "Proof-of-Treasury · Read-only")}
          </span>
          <h1 className="view-title">{vault.name}</h1>
        </div>
        <div className="row-wrap">
          {onBack && (
            <button type="button" className="btn btn-sm" onClick={onBack}>
              {tr(lang, "← Volver", "← Back")}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={handleExportCsv}
            title={tr(
              lang,
              "Descargar libro contable CSV (propuestas, nóminas y escrows)",
              "Download accounting CSV ledger (proposals, payroll streams & escrows)",
            )}
          >
            <IconDownload size={13} />
            {tr(lang, "Exportar CSV", "Export CSV")}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void copyShareUrl()}>
            <IconCopy size={13} />
            {copied ? tr(lang, "Link copiado", "Link copied") : tr(lang, "Compartir", "Share")}
          </button>
        </div>
      </div>

      {/* One container, three figures split by a tone step */}
      <dl className="kpi-strip">
        <div>
          <dt>{tr(lang, "Gobernanza", "Governance")}</dt>
          <dd className="tabular">
            {vault.threshold} {tr(lang, "de", "of")} {vault.members.length}
          </dd>
          <dd className="kpi-sub">
            {tr(lang, "firmas", "signers")} · {vault.network}
          </dd>
        </div>
        <div>
          <dt>{tr(lang, "Nómina comprometida", "Committed Payroll")}</dt>
          <dd className="tabular">{formatAdaCompact(summary.total_payroll_lovelace)}</dd>
          <dd className="kpi-sub">
            {summary.active_streams}{" "}
            {summary.active_streams === 1
              ? tr(lang, "stream activo", "active stream")
              : tr(lang, "streams activos", "active streams")}
          </dd>
        </div>
        <div>
          <dt>{tr(lang, "Escrows por hitos", "Milestone Escrows")}</dt>
          <dd className="tabular">{formatAdaCompact(summary.total_escrow_lovelace)}</dd>
          <dd className="kpi-sub">
            {summary.active_escrows}{" "}
            {summary.active_escrows === 1
              ? tr(lang, "hito bloqueado", "locked milestone")
              : tr(lang, "hitos bloqueados", "locked milestones")}
          </dd>
        </div>
      </dl>

      {/* Catalyst Milestone PoA + CIP-8 Cryptographic Attestation */}
      <section className="section-card" style={{ padding: "14px 16px" }}>
        <div className="row-between" style={{ gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ minWidth: 220, flex: "1 1 260px" }}>
            <div className="row-wrap" style={{ gap: 6, alignItems: "center" }}>
              <IconShield size={14} style={{ color: "var(--primary)" }} />
              <h2 className="section-card-title" style={{ margin: 0 }}>
                Catalyst Milestone Proof-of-Achievement (PoA)
              </h2>
              {attestation && <span className="pill ok">CIP-8 Signed</span>}
            </div>
            <p className="field-hint" style={{ marginTop: 4 }}>
              {tr(
                lang,
                "Generá el reporte auditable con SHA-256 y links a Cardanoscan listo para subir a Project Catalyst.",
                "Generate an auditable SHA-256 report with Cardanoscan links ready to upload to Project Catalyst.",
              )}
            </p>
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleExportPoa("md")}
            >
              <IconDownload size={13} />
              PoA (.md)
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => void handleExportPoa("json")}
            >
              <IconDownload size={13} />
              PoA (.json)
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={signingPoa}
              onClick={() => void handleSignPoaCip8()}
            >
              <IconShield size={13} />
              {signingPoa
                ? tr(lang, "Firmando…", "Signing…")
                : attestation
                  ? tr(lang, "Re-firmar CIP-8", "Re-sign CIP-8")
                  : tr(lang, "Firmar CIP-8", "Sign CIP-8")}
            </button>
          </div>
        </div>
        {poaHash && (
          <div className="field-hint mono" style={{ marginTop: 8, fontSize: 11, wordBreak: "break-all" }}>
            SHA-256: {poaHash}
          </div>
        )}
        {poaNotice && (
          <div className={`note-box ${attestation ? "ok" : ""}`} style={{ marginTop: 8, fontSize: 12 }}>
            {poaNotice}
          </div>
        )}
      </section>

      {/* Verified Activity */}
      <section className="section-card">
        <div className="section-card-head">
          <h2 className="section-card-title">
            {tr(lang, "Pagos y propuestas auditables", "Auditable Payments & Proposals")}
          </h2>
          <span className="pill">{proposals.length + streams.length + escrows.length}</span>
        </div>

        {streams.map((s) => {
          const v = computeVestedPreview(s);
          return (
            <div key={s.id} className="list-row">
              <div className="row-text">
                <span className="row-title">{s.beneficiary_alias}</span>
                <span className="row-sub">
                  Vesting · {v.progressPct.toFixed(0)}% {tr(lang, "devengado", "vested")}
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
              <span className="pill">{statusLabel(e.status)}</span>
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
                {statusLabel(p.status)}
              </span>
            </div>
          </div>
        ))}
      </section>

      {/* Collapsible On-Chain Cryptographic Proof */}
      <details className="tech-details">
        <summary>
          <span className="row-wrap" style={{ gap: 6 }}>
            <IconShield size={14} />{" "}
            {tr(
              lang,
              "Prueba criptográfica on-chain (Cardanoscan)",
              "On-Chain Cryptographic Proof (Cardanoscan)",
            )}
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

import { useEffect, useState } from "react";
import { cardanoscanAddressUrl, cardanoscanTxUrl, missingConfig } from "../config";
import type { CreateProposalPayload, Proposal, Vault } from "../lib/api";
import { formatAdaCompact, shortHash } from "../lib/citaxProtocol";
import { fetchAddressBalanceLovelace } from "../lib/provider";
import type { ConnectedWalletSession } from "../lib/wallet";
import { IconAudit, IconCopy, IconExternal, IconRefresh, IconShield } from "./Icons";
import { PreFlightSimulator } from "./PreFlightSimulator";

interface DashboardProps {
  vault: Vault;
  proposals: Proposal[];
  walletSession: ConnectedWalletSession | null;
  onCreateProposal: (vaultId: string, payload: CreateProposalPayload) => Promise<void>;
  onOpenAudit: (vaultId: string) => void;
  onOpenInbox: () => void;
}

export function Dashboard({
  vault,
  proposals,
  walletSession,
  onCreateProposal,
  onOpenAudit,
  onOpenInbox,
}: DashboardProps) {
  const fallbackBalanceAda = vault.kind === "smart_account" ? 1_250 : 28_400;
  const [liveBalance, setLiveBalance] = useState<{
    address: string;
    lovelace: bigint;
    utxoCount: number;
  } | null>(null);
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [depositAda, setDepositAda] = useState("250");
  const [depositNotice, setDepositNotice] = useState("");
  const [copied, setCopied] = useState(false);

  const vaultProposals = proposals.filter((p) => p.vault_id === vault.id);
  const pendingCount = vaultProposals.filter(
    (p) => p.status === "pending" || p.status === "ready"
  ).length;

  async function refreshOnChainBalance() {
    if (missingConfig().length > 0) return;
    setLoadingBalance(true);
    try {
      const res = await fetchAddressBalanceLovelace(vault.wallet_address);
      setLiveBalance({
        address: vault.wallet_address,
        lovelace: res.lovelace,
        utxoCount: res.utxos.length,
      });
    } catch {
      setLiveBalance(null);
    } finally {
      setLoadingBalance(false);
    }
  }

  useEffect(() => {
    if (missingConfig().length > 0) return;
    let active = true;
    fetchAddressBalanceLovelace(vault.wallet_address)
      .then((res) => {
        if (active) {
          setLiveBalance({
            address: vault.wallet_address,
            lovelace: res.lovelace,
            utxoCount: res.utxos.length,
          });
        }
      })
      .catch(() => {
        if (active) setLiveBalance(null);
      });
    return () => {
      active = false;
    };
  }, [vault.wallet_address]);

  const currentLive = liveBalance?.address === vault.wallet_address ? liveBalance : null;
  const liveBalanceLovelace = currentLive ? currentLive.lovelace : null;
  const utxoCount = currentLive ? currentLive.utxoCount : null;

  const effectiveBalanceAda =
    liveBalanceLovelace !== null ? Number(liveBalanceLovelace) / 1_000_000 : fallbackBalanceAda;

  function handleQuickDeposit(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(depositAda);
    if (!Number.isFinite(amount) || amount <= 0) return;
    if (!walletSession) {
      setDepositNotice(
        `Conectá tu wallet CIP-30 (preprod) para firmar el depósito de ${amount.toLocaleString("en-US")} ADA hacia ${shortHash(vault.wallet_address, 14, 8)}.`
      );
      return;
    }
    setDepositNotice(
      `Depósito preparado (${amount.toLocaleString("en-US")} ADA desde ${walletSession.name}). Se enviará con depositToVault al integrar el deploy de preprod.`
    );
  }

  async function copyAuditLink() {
    const url = `${window.location.origin}/audit/${vault.id}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  const activeGuardrailCount = [
    true, // protocol_fee_guard always active
    Boolean(vault.rules.per_tx_limit_lovelace),
    Boolean(vault.rules.period_limit_lovelace),
    Boolean(vault.rules.cooldown_ms),
    Boolean(vault.rules.allow_list && vault.rules.allow_list.length > 0),
    Boolean(vault.rules.fee_cap_lovelace),
  ].filter(Boolean).length;

  return (
    <div className="stack-lg">
      {/* Header */}
      <div className="page-head">
        <div>
          <div className="kicker">
            {vault.kind === "treasury"
              ? "Main Treasury · Multisig M-de-N"
              : "Operating Smart Account · 1-de-1 con Guardrails"}
          </div>
          <h1 className="page-title">{vault.name}</h1>
          <p className="page-subtitle">
            Control operativo en vivo con políticas <code className="mono">withdraw-0</code>{" "}
            verificables on-chain y transparencia pública instantánea.
          </p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn" onClick={copyAuditLink}>
            <IconCopy size={14} />
            {copied ? "Link copiado" : "Copiar /audit"}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => onOpenAudit(vault.id)}>
            <IconAudit size={14} />
            Portal Público
          </button>
        </div>
      </div>

      {/* 4 Key Metrics */}
      <div className="grid-4">
        <div className="metric-card">
          <div className="row-between">
            <span className="metric-label">Saldo en Bóveda</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: 3 }}
              onClick={refreshOnChainBalance}
              disabled={loadingBalance}
              title="Consultar saldo en preprod"
            >
              <IconRefresh size={13} />
            </button>
          </div>
          <div className="metric-value">
            {formatAdaCompact(BigInt(Math.round(effectiveBalanceAda * 1_000_000)))}
          </div>
          <span className="metric-sub">
            {liveBalanceLovelace !== null
              ? `En vivo (${utxoCount ?? 0} UTxOs en ${vault.network})`
              : "Saldo de referencia (preview)"}
          </span>
        </div>

        <div className="metric-card">
          <span className="metric-label">Quórum Multisig</span>
          <div className="metric-value">
            {vault.threshold} / {vault.members.length}
          </div>
          <span className="metric-sub">
            {vault.threshold > 1 ? "Firmas parciales CIP-30" : "Operación autónoma 1 firma"}
          </span>
        </div>

        <div className="metric-card">
          <span className="metric-label">Guardrails Activos</span>
          <div className="metric-value">{activeGuardrailCount} scripts</div>
          <span className="metric-sub">
            Fee protocolo: {(vault.rules.protocol_fee_bps ?? 50) / 100}% (mín. 1.5 ADA)
          </span>
        </div>

        <div className="metric-card">
          <span className="metric-label">Bandeja de Firmas</span>
          <div className="metric-value">{pendingCount}</div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ alignSelf: "flex-start", padding: "2px 0", color: "var(--primary)" }}
            onClick={onOpenInbox}
          >
            Ver propuestas pendientes →
          </button>
        </div>
      </div>

      {/* Asymmetric Main Grid: Left = Pre-Flight Simulator + Deposit | Right = Dark Inset Proof + Policies */}
      <div className="grid-asym">
        <div className="stack-md">
          <PreFlightSimulator
            vault={vault}
            vaultBalanceAda={effectiveBalanceAda}
            walletSession={walletSession}
            onCreateProposal={onCreateProposal}
          />
        </div>

        <div className="stack-md">
          {/* Dark Inset On-Chain Identity */}
          <div className="code-panel">
            <div className="code-head">
              <span>on-chain/vault-identity.cardano</span>
              <span>{vault.network}</span>
            </div>
            <div className="code-body stack-sm">
              <div className="code-kv">
                <span className="code-k">vault_id</span>
                <span className="code-v">{vault.id}</span>
                <span className="code-k">wallet_address</span>
                <span className="code-v">
                  <a
                    href={cardanoscanAddressUrl(vault.wallet_address)}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: "#6AA8FF" }}
                  >
                    {shortHash(vault.wallet_address, 16, 10)} <IconExternal size={11} />
                  </a>
                </span>
                <span className="code-k">wallet_policy</span>
                <span className="code-v">{shortHash(vault.wallet_policy, 16, 10)}</span>
                <span className="code-k">settings_nft</span>
                <span className="code-v">{shortHash(vault.settings_policy, 16, 10)}</span>
                {vault.tx_hash && (
                  <>
                    <span className="code-k">deploy_tx</span>
                    <span className="code-v">
                      <a
                        href={cardanoscanTxUrl(vault.tx_hash)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "#6AA8FF" }}
                      >
                        {shortHash(vault.tx_hash, 14, 8)} <IconExternal size={11} />
                      </a>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Active Rules Summary */}
          <div className="card stack-sm">
            <div className="row-wrap" style={{ gap: 6 }}>
              <IconShield size={15} style={{ color: "var(--primary)" }} />
              <h3 className="card-title" style={{ margin: 0 }}>
                Políticas On-Chain & Miembros
              </h3>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <tbody>
                  <tr>
                    <td className="muted">Límite por tx</td>
                    <td className="tabular" style={{ fontWeight: 600 }}>
                      {vault.rules.per_tx_limit_lovelace
                        ? formatAdaCompact(vault.rules.per_tx_limit_lovelace)
                        : "Sin límite"}
                    </td>
                  </tr>
                  <tr>
                    <td className="muted">Límite por período</td>
                    <td className="tabular" style={{ fontWeight: 600 }}>
                      {vault.rules.period_limit_lovelace
                        ? formatAdaCompact(vault.rules.period_limit_lovelace)
                        : "Desactivado"}
                    </td>
                  </tr>
                  <tr>
                    <td className="muted">Cooldown</td>
                    <td className="tabular" style={{ fontWeight: 600 }}>
                      {vault.rules.cooldown_ms
                        ? `${Math.round(vault.rules.cooldown_ms / 60_000)} min`
                        : "Sin cooldown"}
                    </td>
                  </tr>
                  <tr>
                    <td className="muted">Allowlist</td>
                    <td style={{ fontWeight: 600 }}>
                      {vault.rules.allow_list && vault.rules.allow_list.length > 0
                        ? `${vault.rules.allow_list.length} direcciones`
                        : "Abierta"}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="stack-sm" style={{ marginTop: 6 }}>
              {vault.members.map((m) => (
                <div key={m.key_hash} className="row-between" style={{ fontSize: 12.5 }}>
                  <strong>{m.alias}</strong>
                  <span className="pill mono" style={{ fontSize: 11 }}>
                    {shortHash(m.key_hash, 10, 6)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Deposit */}
          <form className="card stack-sm" onSubmit={handleQuickDeposit}>
            <h3 className="card-title">Depósito Rápido a Bóveda</h3>
            <p className="card-desc">
              Agrega tADA preservando el NFT de la <code className="mono">Smart Wallet</code> y sus
              reglas activas (<code className="mono">depositToVault</code>).
            </p>
            <div className="row-wrap">
              <input
                type="number"
                min={2}
                step="any"
                className="input tabular"
                style={{ flex: 1 }}
                value={depositAda}
                onChange={(e) => setDepositAda(e.target.value)}
              />
              <button type="submit" className="btn btn-ink">
                Depositar ADA
              </button>
            </div>
            {depositNotice && <div className="note-box">{depositNotice}</div>}
          </form>
        </div>
      </div>
    </div>
  );
}

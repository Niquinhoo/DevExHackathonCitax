import { useEffect, useState } from "react";
import { cardanoscanAddressUrl, missingConfig } from "../config";
import {
  apiClient,
  type AgentSimulateResponse,
  type CreateProposalPayload,
  type MilestoneEscrow,
  type PayrollStream,
  type Proposal,
  type Vault,
} from "../lib/api";
import { tr, useLang } from "../lib/i18n";
import { computeVestedPreview, formatAdaCompact, shortHash, statusLabel } from "../lib/citaxProtocol";
import { fetchAddressBalanceLovelace } from "../lib/provider";
import {
  errorMessage,
  getVaultDeployment,
  liveBlocker,
  liveDeposit,
  liveMode,
  liveSetProtocolPaused,
  protocolAdminKeyHash,
  readProtocolPaused,
} from "../lib/citax";
import type { ConnectedWalletSession } from "../lib/wallet";
import {
  IconArrowDown,
  IconAudit,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconExternal,
  IconPullRequest,
  IconRefresh,
  IconSend,
  IconShield,
  IconStream,
  IconVault,
  IconX,
} from "./Icons";
import { PreFlightSimulator } from "./PreFlightSimulator";
import { AgentPromptInjectionDemo } from "./AgentPromptInjectionDemo";

interface DashboardProps {
  vaults: Vault[];
  vault: Vault;
  onSelectVault: (id: string) => void;
  proposals: Proposal[];
  streams: PayrollStream[];
  escrows: MilestoneEscrow[];
  walletSession: ConnectedWalletSession | null;
  onCreateProposal: (vaultId: string, payload: CreateProposalPayload) => Promise<void>;
  onOpenAudit: (vaultId: string) => void;
  onOpenInbox: () => void;
  onOpenPayroll: () => void;
  walletBar: React.ReactNode;
}

export function Dashboard({
  vaults,
  vault,
  onSelectVault,
  proposals,
  streams,
  escrows,
  walletSession,
  onCreateProposal,
  onOpenAudit,
  onOpenInbox,
  onOpenPayroll,
  walletBar,
}: DashboardProps) {
  const lang = useLang();
  const [balancesByAddress, setBalancesByAddress] = useState<
    Record<string, { lovelace: bigint; utxoCount: number } | { error: true }>
  >({});
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [showSendSheet, setShowSendSheet] = useState(false);
  const [showDepositSheet, setShowDepositSheet] = useState(false);
  const [showAgentSheet, setShowAgentSheet] = useState(false);
  const [agentAddr, setAgentAddr] = useState(
    () => vault.rules.allow_list?.[0] ?? "addr_test1approved_vendor_api_001",
  );
  const [agentAda, setAgentAda] = useState("10");
  const [agentCooldownTest, setAgentCooldownTest] = useState(false);
  const [agentSimBusy, setAgentSimBusy] = useState(false);
  const [agentSimResult, setAgentSimResult] = useState<AgentSimulateResponse | null>(null);
  const [depositAda, setDepositAda] = useState("250");
  const [depositNote, setDepositNote] = useState("");
  const [depositing, setDepositing] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [protocol, setProtocol] = useState<{ paused: boolean } | null>(null);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [pauseNote, setPauseNote] = useState<{ ok: boolean; msg: string } | null>(null);
  const isProtocolAdmin =
    walletSession !== null &&
    !liveBlocker(walletSession) &&
    walletSession.paymentKeyHash === protocolAdminKeyHash();

  // Real Settings `paused` flag; unknown (null) when no provider is configured.
  useEffect(() => {
    let active = true;
    readProtocolPaused()
      .then((paused) => {
        if (active) setProtocol({ paused });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function handleTogglePause() {
    if (!walletSession || !protocol) return;
    const next = !protocol.paused;
    setPauseBusy(true);
    setPauseNote(null);
    try {
      const txHash = await liveSetProtocolPaused(walletSession, next, (msg) =>
        setPauseNote({ ok: true, msg }),
      );
      setProtocol({ paused: next });
      setPauseNote({
        ok: true,
        msg: `${next ? tr(lang, "Protocolo pausado", "Protocol paused") : tr(lang, "Protocolo reanudado", "Protocol resumed")}: ${shortHash(txHash, 10, 6)}.`,
      });
    } catch (err) {
      setPauseNote({ ok: false, msg: errorMessage(err) });
    } finally {
      setPauseBusy(false);
    }
  }

  const vaultProposals = proposals.filter((p) => p.vault_id === vault.id);
  const vaultStreams = streams.filter((s) => s.vault_id === vault.id);
  const vaultEscrows = escrows.filter((e) => e.vault_id === vault.id);
  const pendingProposals = vaultProposals.filter(
    (p) => p.status === "pending" || p.status === "ready"
  );

  async function refreshOnChainBalance() {
    if (missingConfig().length > 0) return;
    setLoadingBalance(true);
    try {
      const res = await fetchAddressBalanceLovelace(vault.wallet_address);
      setBalancesByAddress((prev) => ({
        ...prev,
        [vault.wallet_address]: {
          lovelace: res.lovelace,
          utxoCount: res.utxos.length,
        },
      }));
    } catch {
      setBalancesByAddress((prev) => ({
        ...prev,
        [vault.wallet_address]: { error: true },
      }));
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
          setBalancesByAddress((prev) => ({
            ...prev,
            [vault.wallet_address]: {
              lovelace: res.lovelace,
              utxoCount: res.utxos.length,
            },
          }));
        }
      })
      .catch(() => {
        if (active) {
          setBalancesByAddress((prev) => ({
            ...prev,
            [vault.wallet_address]: { error: true },
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [vault.wallet_address]);

  const balanceEntry = balancesByAddress[vault.wallet_address];
  const currentLive = balanceEntry && !("error" in balanceEntry) ? balanceEntry : null;
  const balanceUnavailable =
    missingConfig().length > 0 || (balanceEntry !== undefined && "error" in balanceEntry);
  const effectiveBalanceAda = currentLive ? Number(currentLive.lovelace) / 1_000_000 : 0;
  const smartAccountVault = vaults.find((v) => v.kind === "smart_account");
  const hasAgentGuardrails = Boolean(
    vault.rules.per_tx_limit_lovelace ||
      vault.rules.period_limit_lovelace ||
      vault.rules.cooldown_ms ||
      (vault.rules.allow_list && vault.rules.allow_list.length > 0),
  );

  async function copyAddress() {
    await navigator.clipboard.writeText(vault.wallet_address).catch(() => {});
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1500);
  }

  async function handleDepositSubmit(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(depositAda);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const deployment = getVaultDeployment(vault.id);
    if (!walletSession || !deployment || liveBlocker(walletSession)) {
      setDepositNote(
        tr(
          lang,
          `Enviá ${amount.toLocaleString("en-US")} tADA a la dirección de arriba desde cualquier wallet.`,
          `Send ${amount.toLocaleString("en-US")} tADA to the address above from any wallet.`,
        ),
      );
      return;
    }
    setDepositing(true);
    setDepositNote(tr(lang, "Firmá el depósito en tu wallet…", "Sign the deposit in your wallet…"));
    try {
      const txHash = await liveDeposit(walletSession, deployment, BigInt(Math.round(amount * 1_000_000)));
      setDepositNote(
        tr(
          lang,
          `Depósito enviado: ${shortHash(txHash, 10, 6)}. El saldo se actualiza al confirmarse.`,
          `Deposit submitted: ${shortHash(txHash, 10, 6)}. Balance updates once confirmed.`,
        ),
      );
    } catch (err) {
      setDepositNote(`${tr(lang, "No se pudo depositar", "Deposit failed")}: ${errorMessage(err)}`);
    } finally {
      setDepositing(false);
    }
  }

  async function runAgentSimulation(recipient: string, ada: number, triggerCooldown = false) {
    const amountLovelace = Math.max(1, Math.round(ada * 1_000_000));
    setAgentSimBusy(true);
    try {
      const res = await apiClient.simulateAgentSpend(vault.id, {
        recipient: recipient.trim(),
        amount_lovelace: amountLovelace,
        simulated_last_spend_at_ms: triggerCooldown ? Date.now() - 5_000 : undefined,
      });
      setAgentSimResult(res);
    } catch {
      // Offline fallback mirroring api-rust guardrails so the sandbox works even without api-rust
      const bps = vault.rules.protocol_fee_bps ?? 50;
      const fee = bps === 0 ? 0 : Math.max(1_500_000, Math.ceil((amountLovelace * bps) / (10_000 - bps)));
      const outflow = amountLovelace + fee;
      const checks = [];
      if (vault.rules.per_tx_limit_lovelace) {
        const ok = outflow < vault.rules.per_tx_limit_lovelace;
        checks.push({
          rule: "lovelace_spending_limit",
          passed: ok,
          detail: ok
            ? `Outflow ${outflow} < ${tr(lang, "tope", "cap")} ${vault.rules.per_tx_limit_lovelace} lovelace`
            : `${tr(lang, "Bloqueado on-chain", "Blocked on-chain")}: outflow ${outflow} >= ${tr(lang, "tope", "cap")} ${vault.rules.per_tx_limit_lovelace} lovelace`,
        });
      }
      if (vault.rules.cooldown_ms) {
        const ok = !triggerCooldown;
        checks.push({
          rule: "spending_window",
          passed: ok,
          detail: ok
            ? tr(lang, `Cooldown de ${vault.rules.cooldown_ms} ms cumplido`, `Cooldown of ${vault.rules.cooldown_ms} ms satisfied`)
            : tr(
                lang,
                `Bloqueado on-chain: ventana anti-loop (${vault.rules.cooldown_ms} ms) activa`,
                `Blocked on-chain: anti-loop window (${vault.rules.cooldown_ms} ms) active`,
              ),
        });
      }
      if (vault.rules.allow_list && vault.rules.allow_list.length > 0) {
        const ok = vault.rules.allow_list.includes(recipient.trim());
        checks.push({
          rule: "full_recipient_allow_list",
          passed: ok,
          detail: ok
            ? tr(lang, "Proveedor aprobado en allowlist", "Vendor approved in allowlist")
            : tr(lang, "Bloqueado on-chain: destinatario fuera de allowlist", "Blocked on-chain: recipient not in allowlist"),
        });
      }
      checks.push({
        rule: "protocol_fee_guard",
        passed: bps <= 500,
        detail: `Fee ${bps} bps -> ${fee} lovelace ${tr(lang, "con", "with")} FeeTag`,
      });
      const allowed = checks.every((c) => c.passed);
      const countLabel = checks.length === 1 ? "1 guardrail on-chain" : `${checks.length} guardrails on-chain`;
      setAgentSimResult({
        vault_id: vault.id,
        allowed,
        summary: allowed
          ? tr(lang, `Pago de agente IA APROBADO por ${countLabel}.`, `AI agent payment APPROVED by ${countLabel}.`)
          : `${tr(lang, "Pago de agente IA BLOQUEADO on-chain por", "AI agent payment BLOCKED on-chain by")}: ${checks.filter((c) => !c.passed).map((c) => c.rule).join(", ")}`,
        requested_lovelace: amountLovelace,
        protocol_fee_lovelace: fee,
        total_outflow_lovelace: outflow,
        checks,
      });
    } finally {
      setAgentSimBusy(false);
    }
  }

  const onChainDetailsContent = (
    <>
      <div className="row-wrap" style={{ gap: 6 }}>
        <span className="pill cobalt">
          Fee {(vault.rules.protocol_fee_bps ?? 50) / 100}% ({tr(lang, "mín.", "min.")} 1.5 ADA)
        </span>
        {protocol?.paused ? (
          <span className="pill danger">{tr(lang, "Protocolo pausado", "Protocol paused")}</span>
        ) : (
          <span className="pill ok">{tr(lang, "Protocolo activo", "Protocol active")}</span>
        )}
        <span className="pill">
          {vault.threshold} {tr(lang, "de", "of")} {vault.members.length}{" "}
          {vault.members.length === 1
            ? tr(lang, "firmante", "signer")
            : tr(lang, "firmantes", "signers")}
        </span>
        {vault.rules.per_tx_limit_lovelace && (
          <span className="pill">
            {tr(lang, "Tope/tx", "Cap/tx")}: {formatAdaCompact(vault.rules.per_tx_limit_lovelace)}
          </span>
        )}
        {vault.rules.period_limit_lovelace && (
          <span className="pill">
            {tr(lang, "Período", "Period")}: {formatAdaCompact(vault.rules.period_limit_lovelace)}
          </span>
        )}
        {vault.rules.cooldown_ms && (
          <span className="pill">
            Cooldown: {Math.round(vault.rules.cooldown_ms / 60_000)}m
          </span>
        )}
        {vault.rules.allow_list && vault.rules.allow_list.length > 0 && (
          <span className="pill">
            Allowlist: {vault.rules.allow_list.length} {tr(lang, "dir.", "addr.")}
          </span>
        )}
      </div>

      {isProtocolAdmin && protocol && (
        <div className="row-wrap" style={{ gap: 8 }}>
          <button
            type="button"
            className={`btn btn-sm ${protocol.paused ? "btn-primary" : "btn-ink"}`}
            disabled={pauseBusy}
            onClick={() => void handleTogglePause()}
          >
            <IconShield size={13} />
            {pauseBusy
              ? tr(lang, "Aplicando en Settings…", "Applying in Settings…")
              : protocol.paused
                ? tr(lang, "Reanudar protocolo", "Resume protocol")
                : tr(lang, "Pausa de emergencia", "Emergency pause")}
          </button>
          <span className="field-hint">
            {tr(lang, "Congela todos los gastos de bóvedas vía ProtocolSettings.", "Freezes all vault spending via ProtocolSettings.")}
          </span>
        </div>
      )}
      {pauseNote && <div className={`note-box ${pauseNote.ok ? "ok" : "danger"}`}>{pauseNote.msg}</div>}

      <div className="code-panel">
        <div className="code-head">
          <span>{vault.id}</span>
          <span>{vault.network}</span>
        </div>
        <div className="code-body">
          <div className="code-kv">
            <span className="code-k">wallet_address</span>
            <span className="code-v">
              <a
                href={cardanoscanAddressUrl(vault.wallet_address)}
                target="_blank"
                rel="noopener noreferrer"
              >
                {shortHash(vault.wallet_address, 18, 10)} <IconExternal size={11} />
              </a>
            </span>
            <span className="code-k">wallet_policy</span>
            <span className="code-v">{shortHash(vault.wallet_policy, 18, 10)}</span>
            <span className="code-k">settings_nft</span>
            <span className="code-v">{shortHash(vault.settings_policy, 18, 10)}</span>
            <span className="code-k">{tr(lang, "firmantes", "signers")}</span>
            <span className="code-v">
              {vault.members.map((m) => m.alias).join(" · ")}
            </span>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="bento-dashboard">
      <div className="bento-top">
      <header className="hero">
        <div className="hero-art" aria-hidden="true">
          <span className="outer-orbit" />
          <span className="inner-orbit" />
          <span className="light-orbit" />
        </div>

        <div className="hero-top">
          <span className="brand-group">
            <span className="brand-mark">
              <IconVault size={16} />
            </span>
            <span className="brand-name">Citax Vault</span>
          </span>
          {walletBar}
        </div>

        <div className="hero-intro">
          <h1>{vault.name}</h1>
          <div className="row-wrap">
            {vaults.length > 1 && (
              <label className="switch-chip">
                <span>{tr(lang, "Cambiar bóveda", "Switch vault")}</span>
                <IconChevronDown size={14} />
                <select
                  aria-label={tr(lang, "Cambiar de bóveda", "Switch vault")}
                  value={vault.id}
                  onChange={(e) => onSelectVault(e.target.value)}
                >
                  {vaults.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              className="icon-circle-btn"
              onClick={() => void refreshOnChainBalance()}
              disabled={loadingBalance}
              aria-label={tr(lang, "Actualizar saldo on-chain", "Refresh on-chain balance")}
              title={tr(lang, "Actualizar saldo on-chain", "Refresh on-chain balance")}
            >
              <IconRefresh size={16} />
            </button>
          </div>
        </div>

        <div className="balance-block">
          <span className="balance-label">
            {currentLive
              ? `${tr(lang, "Saldo on-chain", "On-chain balance")} · ${currentLive.utxoCount} UTxO`
              : balanceUnavailable
                ? tr(lang, "Sin conexión on-chain", "Offline on-chain")
                : `${tr(lang, "Consultando", "Querying")} ${vault.network}…`}
          </span>
          <strong
            className="balance-amount"
            title={
              currentLive
                ? formatAdaCompact(currentLive.lovelace)
                : tr(lang, "Consultando saldo on-chain", "Querying on-chain balance")
            }
          >
            {currentLive
              ? effectiveBalanceAda.toLocaleString("en-US", { maximumFractionDigits: 2 })
              : "—"}{" "}
            <small>ADA</small>
          </strong>
          <button type="button" className="hero-address" onClick={() => void copyAddress()}>
            <span className="mono">{shortHash(vault.wallet_address, 12, 8)}</span>
            <IconCopy size={13} />
            <span>{copiedAddr ? tr(lang, "Copiada", "Copied") : tr(lang, "Copiar", "Copy")}</span>
          </button>
        </div>

        <div className="hero-footer">
          <div className="hero-activity">
            <span className="count-pill">
              {vault.kind === "treasury"
                ? `${tr(lang, "Firma", "Multisig")} ${vault.threshold} ${tr(lang, "de", "of")} ${vault.members.length}`
                : tr(lang, "Tarjeta 1 de 1", "1-of-1 Card")}
            </span>
            <span className="hero-hint">{vault.network}</span>
          </div>
          <button type="button" className="hero-link" onClick={() => onOpenAudit(vault.id)}>
            <IconAudit size={17} />
            {tr(lang, "Auditoría pública", "Public Audit")}
            <IconChevronRight size={16} />
          </button>
        </div>

        <div className="hero-desktop-actions">
          <button type="button" className="hero-btn-white" onClick={() => setShowSendSheet(true)}>
            <IconSend size={16} />
            {tr(lang, "Enviar desde la bóveda", "Send from vault")}
          </button>
          <button
            type="button"
            className="hero-btn-glass"
            onClick={() => {
              setDepositNote("");
              setShowDepositSheet(true);
            }}
          >
            <IconArrowDown size={16} />
            {tr(lang, "Depositar tADA", "Deposit tADA")}
          </button>
        </div>
      </header>

      <aside className="bento-quick-panel" aria-label={tr(lang, "Accesos rápidos", "Quick Actions")}>
        <h2 className="bento-panel-title">{tr(lang, "Accesos rápidos", "Quick Actions")}</h2>
        <button type="button" className="bento-link" onClick={onOpenPayroll}>
          <div className="bento-link-main">
            <span className="bento-link-icon cobalt"><IconStream size={16} /></span>
            <div>
              <strong>{tr(lang, "Nómina Batch (1 firma)", "Batch Payroll (1 sig)")}</strong>
              <span>{tr(lang, "Streams lineales Vesting", "Linear Vesting streams")}</span>
            </div>
          </div>
          <IconChevronRight size={16} className="bento-link-arrow" />
        </button>
        <button type="button" className="bento-link" onClick={onOpenInbox}>
          <div className="bento-link-main">
            <span className="bento-link-icon"><IconPullRequest size={16} /></span>
            <div>
              <strong>{tr(lang, "Bandeja de firmas", "Signatures Inbox")}</strong>
              <span>
                {tr(lang, "Coordinación", "Coordination")} {vault.threshold}{" "}
                {tr(lang, "de", "of")} {vault.members.length}
                {pendingProposals.length > 0 ? ` · ${pendingProposals.length} ${tr(lang, "pend.", "pending")}` : ""}
              </span>
            </div>
          </div>
          <IconChevronRight size={16} className="bento-link-arrow" />
        </button>
        <button
          type="button"
          className="bento-link"
          onClick={() => {
            setAgentSimResult(null);
            setShowAgentSheet(true);
          }}
        >
          <div className="bento-link-main">
            <span className="bento-link-icon"><IconShield size={16} /></span>
            <div>
              <strong>AI Agent Card Sandbox</strong>
              <span>{tr(lang, "Probar guardrails on-chain", "Test on-chain guardrails")}</span>
            </div>
          </div>
          <IconChevronRight size={16} className="bento-link-arrow" />
        </button>
        <button type="button" className="bento-link" onClick={() => onOpenAudit(vault.id)}>
          <div className="bento-link-main">
            <span className="bento-link-icon"><IconAudit size={16} /></span>
            <div>
              <strong>Portal Proof-of-Treasury</strong>
              <span>{tr(lang, "Link público /audit", "Public /audit link")}</span>
            </div>
          </div>
          <IconChevronRight size={16} className="bento-link-arrow" />
        </button>
      </aside>
      </div>

      <button type="button" className="primary-cta mobile-only-cta" onClick={() => setShowSendSheet(true)}>
        <span className="cta-lead"><IconSend size={20} /></span>
        {tr(lang, "Enviar desde la bóveda", "Send from vault")}
        <span className="cta-trail"><IconChevronRight size={18} /></span>
      </button>

      <div className="quick-actions mobile-only-actions">
        <button
          type="button"
          className="quick-btn"
          onClick={() => {
            setDepositNote("");
            setShowDepositSheet(true);
          }}
        >
          <span className="quick-icon"><IconArrowDown size={16} /></span>
          <span className="quick-label">{tr(lang, "Depositar", "Deposit")}</span>
        </button>
        <button type="button" className="quick-btn" onClick={onOpenPayroll}>
          <span className="quick-icon"><IconStream size={16} /></span>
          <span className="quick-label">{tr(lang, "Nómina", "Payroll")}</span>
        </button>
        <button type="button" className="quick-btn" onClick={onOpenInbox}>
          <span className="quick-icon"><IconPullRequest size={16} /></span>
          <span className="quick-label">{tr(lang, "Firmas", "Signatures")}</span>
        </button>
        <button
          type="button"
          className="quick-btn"
          onClick={() => {
            setAgentSimResult(null);
            setShowAgentSheet(true);
          }}
        >
          <span className="quick-icon"><IconShield size={16} /></span>
          <span className="quick-label">{tr(lang, "Agente IA", "AI Agent")}</span>
        </button>
      </div>

      {/* PENDING MULTISIG ACTION BANNER */}
      {pendingProposals.length > 0 && (
        <button type="button" className="action-banner" onClick={onOpenInbox}>
          <div className="row-main">
            <span className="row-icon cobalt">
              <IconPullRequest size={16} />
            </span>
            <div className="row-text">
              <span className="row-title">
                {pendingProposals.length === 1
                  ? tr(lang, "1 aprobación pendiente", "1 pending approval")
                  : tr(
                      lang,
                      `${pendingProposals.length} aprobaciones pendientes`,
                      `${pendingProposals.length} pending approvals`,
                    )}
              </span>
              <span className="row-sub">
                {tr(lang, "Revisá y firmá propuestas multisig de", "Review and sign multisig proposals for")} {vault.name}
              </span>
            </div>
          </div>
          <IconChevronRight size={16} style={{ color: "var(--primary)", flexShrink: 0 }} />
        </button>
      )}

      {/* BENTO BOTTOM ROW (Movimientos recientes 7fr + Datos on-chain 5fr on desktop) */}
      <div className="bento-bottom">
      {/* CLEAN RECENT ACTIVITY LIST */}
      <section className="section-card bento-activity-card">
        <div className="section-card-head">
          <h2 className="section-card-title">{tr(lang, "Movimientos recientes", "Recent activity")}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenPayroll}>
            {tr(lang, "Ver todos", "View all")} <IconChevronRight size={15} />
          </button>
        </div>

        {vaultProposals.length === 0 && vaultStreams.length === 0 && vaultEscrows.length === 0 ? (
          <div className="list-row">
            <span className="row-sub">
              {tr(lang, "Todavía no hay movimientos en esta bóveda.", "No activity in this vault yet.")}
            </span>
          </div>
        ) : (
          <>
            {vaultProposals.slice(0, 2).map((p) => (
              <div
                key={p.id}
                className="list-row clickable"
                onClick={onOpenInbox}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") onOpenInbox();
                }}
              >
                <div className="row-main">
                  <span className="row-icon cobalt">
                    <IconPullRequest size={15} />
                  </span>
                  <div className="row-text">
                    <span className="row-title">{p.description}</span>
                    <span className="row-sub">
                      {tr(lang, "Firmas", "Signatures")} {p.signed_by.length}/{p.threshold} · {statusLabel(p.kind)}
                    </span>
                  </div>
                </div>
                <div className="row-right">
                  <strong className="tabular">{formatAdaCompact(p.amount_lovelace)}</strong>
                  <span className={`pill ${p.status === "ready" || p.status === "submitted" ? "ok" : "cobalt"}`}>
                    {statusLabel(p.status)}
                  </span>
                </div>
              </div>
            ))}

            {vaultStreams.slice(0, 2).map((s) => {
              const v = computeVestedPreview(s);
              return (
                <div
                  key={s.id}
                  className="list-row clickable"
                  onClick={onOpenPayroll}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") onOpenPayroll();
                  }}
                >
                  <div className="row-main">
                    <span className="row-icon">
                      <IconStream size={15} />
                    </span>
                    <div className="row-text">
                      <span className="row-title">{s.beneficiary_alias}</span>
                      <span className="row-sub">
                        {tr(lang, "Nómina Vesting", "Vesting payroll")} · {v.progressPct.toFixed(0)}% {tr(lang, "devengado", "vested")}
                      </span>
                    </div>
                  </div>
                  <div className="row-right">
                    <strong className="tabular">{formatAdaCompact(s.total_lovelace)}</strong>
                    <span className="pill">{statusLabel(s.status)}</span>
                  </div>
                </div>
              );
            })}

            {vaultEscrows.slice(0, 2).map((e) => (
              <div
                key={e.id}
                className="list-row clickable"
                onClick={onOpenPayroll}
                role="button"
                tabIndex={0}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") onOpenPayroll();
                }}
              >
                <div className="row-main">
                  <span className="row-icon">
                    <IconShield size={15} />
                  </span>
                  <div className="row-text">
                    <span className="row-title">{e.title}</span>
                    <span className="row-sub">Escrow · {e.payee_alias}</span>
                  </div>
                </div>
                <div className="row-right">
                  <strong className="tabular">{formatAdaCompact(e.amount_lovelace)}</strong>
                  <span className="pill">{statusLabel(e.status)}</span>
                </div>
              </div>
            ))}
          </>
        )}
      </section>

      {/* COLLAPSIBLE ON-CHAIN & GUARDRAILS DETAILS (Mobile) */}
      <details className="tech-details mobile-only-details">
        <summary>
          <span className="row-wrap" style={{ gap: 6 }}>
            <IconShield size={14} />
            {tr(lang, "Reglas de seguridad y datos on-chain", "Security rules & on-chain data")}
          </span>
          <IconChevronDown size={14} />
        </summary>
        <div className="tech-details-body">
          {onChainDetailsContent}
        </div>
      </details>

      {/* BENTO ON-CHAIN CARD (Desktop) */}
      <section className="bento-onchain-card" aria-label={tr(lang, "Datos on-chain y reglas", "On-chain data & rules")}>
        <div className="bento-onchain-head">
          <h2 className="bento-panel-title">{tr(lang, "Datos on-chain y reglas", "On-chain data & rules")}</h2>
          <span className="pill cobalt">Plutus V3</span>
        </div>
        <div className="stack-sm">
          {onChainDetailsContent}
        </div>
      </section>
      </div>

      {/* SEND SHEET (with inline Pre-Flight Simulator) */}
      {showSendSheet && (
        <PreFlightSimulator
          vault={vault}
          vaultBalanceAda={effectiveBalanceAda}
          walletSession={walletSession}
          protocolPaused={protocol?.paused ?? false}
          onCreateProposal={onCreateProposal}
          onClose={() => setShowSendSheet(false)}
        />
      )}

      {/* DEPOSIT SHEET */}
      {showDepositSheet && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, "Depositar ADA", "Deposit ADA")}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDepositSheet(false);
          }}
        >
          <form className="sheet-card" onSubmit={(e) => void handleDepositSubmit(e)}>
            <div className="row-between">
              <h2>
                {tr(lang, "Depositar en", "Deposit to")} {vault.name}
              </h2>
              <button
                type="button"
                className="icon-circle-btn"
                onClick={() => setShowDepositSheet(false)}
                aria-label={tr(lang, "Cerrar", "Close")}
              >
                <IconX size={14} />
              </button>
            </div>

            <div className="code-panel">
              <div className="code-head">
                <span>
                  {tr(lang, "Dirección de bóveda", "Vault address")} ({vault.network})
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: "2px 8px", fontSize: 11 }}
                  onClick={() => void copyAddress()}
                >
                  <IconCopy size={11} /> {copiedAddr ? tr(lang, "Copiada", "Copied") : tr(lang, "Copiar", "Copy")}
                </button>
              </div>
              <div className="code-body">{vault.wallet_address}</div>
            </div>

            <div className="field">
              <label htmlFor="depAda">{tr(lang, "Monto a depositar (ADA)", "Amount to deposit (ADA)")}</label>
              <input
                id="depAda"
                type="number"
                min={2}
                step="any"
                className="input amount-input"
                value={depositAda}
                onChange={(e) => setDepositAda(e.target.value)}
                required
              />
            </div>

            <p className={`mode-line${liveMode(walletSession, vault.id).live ? " live" : ""}`}>
              {liveMode(walletSession, vault.id).text}
            </p>
            {depositNote && <div className="note-box">{depositNote}</div>}

            <div className="row-between" style={{ gap: 12 }}>
              <span className="field-hint">{tr(lang, "Preserva el NFT y las reglas activas.", "Keeps the NFT and active rules intact.")}</span>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ flex: "1 1 160px" }}
                disabled={depositing}
              >
                <IconArrowDown size={14} />
                {depositing ? tr(lang, "Firmando…", "Signing…") : tr(lang, "Depositar", "Deposit")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* AI AGENT SANDBOX SHEET */}
      {showAgentSheet && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={tr(lang, "Simulador de Agente IA", "AI Agent simulator")}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAgentSheet(false);
          }}
        >
          <div className="sheet-card stack-sm">
            <div className="row-between">
              <div>
                <h2>AI Agent Card · Sandbox</h2>
                <span className="field-hint">
                  {tr(lang, "Probá los guardrails on-chain de", "Test the on-chain guardrails of")} {vault.name}{" "}
                  {tr(lang, "frente a pagos autónomos o ataques.", "against autonomous payments or attacks.")}
                </span>
              </div>
              <button
                type="button"
                className="icon-circle-btn"
                onClick={() => setShowAgentSheet(false)}
                aria-label={tr(lang, "Cerrar", "Close")}
              >
                <IconX size={14} />
              </button>
            </div>

            {!hasAgentGuardrails && (
              <div className="note-box" style={{ display: "grid", gap: 8 }}>
                <span>
                  <strong>{vault.name}</strong>{" "}
                  {tr(
                    lang,
                    `es una Tesorería M-de-N (protegida por quórum ${vault.threshold}-de-${vault.members.length}, sin límites de tarjeta de agente IA).`,
                    `is an M-of-N Treasury (protected by a ${vault.threshold}-of-${vault.members.length} quorum, no AI agent card limits).`,
                  )}
                </span>
                {smartAccountVault && smartAccountVault.id !== vault.id && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      onSelectVault(smartAccountVault.id);
                      setAgentAddr(smartAccountVault.rules.allow_list?.[0] ?? "");
                      setAgentSimResult(null);
                    }}
                  >
                    {tr(lang, "Cambiar a", "Switch to")} {smartAccountVault.name}
                  </button>
                )}
              </div>
            )}

            <AgentPromptInjectionDemo vault={vault} />

            <div className="row-wrap" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={agentSimBusy}
                onClick={() => {
                  const safeAddr = vault.rules.allow_list?.[0] ?? "addr_test1approved_vendor_api_001";
                  setAgentAddr(safeAddr);
                  setAgentAda("10");
                  setAgentCooldownTest(false);
                  void runAgentSimulation(safeAddr, 10, false);
                }}
              >
                {tr(lang, "Simular pago válido (10 ADA)", "Simulate valid payment (10 ADA)")}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={agentSimBusy}
                onClick={() => {
                  const badAddr = "addr_test1attacker_prompt_injection_999";
                  setAgentAddr(badAddr);
                  setAgentAda("800");
                  setAgentCooldownTest(true);
                  void runAgentSimulation(badAddr, 800, true);
                }}
              >
                {tr(lang, "Simular ataque / loop (800 ADA)", "Simulate attack / loop (800 ADA)")}
              </button>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="agAddr">{tr(lang, "Proveedor destino", "Recipient vendor")}</label>
                <input
                  id="agAddr"
                  className="input mono"
                  style={{ fontSize: 11.5 }}
                  value={agentAddr}
                  onChange={(e) => setAgentAddr(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="agAda">{tr(lang, "Monto (ADA)", "Amount (ADA)")}</label>
                <input
                  id="agAda"
                  type="number"
                  min={1}
                  step="any"
                  className="input tabular"
                  value={agentAda}
                  onChange={(e) => setAgentAda(e.target.value)}
                />
              </div>
            </div>

            <button
              type="button"
              className="btn btn-ink"
              disabled={agentSimBusy}
              onClick={() => void runAgentSimulation(agentAddr, Number(agentAda) || 1, agentCooldownTest)}
            >
              {agentSimBusy
                ? tr(lang, "Evaluando reglas…", "Evaluating rules…")
                : tr(lang, "Evaluar contra guardrails on-chain", "Evaluate against on-chain guardrails")}
            </button>

            {agentSimResult && (
              <div className="stack-sm">
                <div className={`note-box ${agentSimResult.allowed ? "ok" : "danger"}`}>
                  <strong>{agentSimResult.summary}</strong>
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    {tr(lang, "Outflow total", "Total outflow")}: {formatAdaCompact(agentSimResult.total_outflow_lovelace)} (fee:{" "}
                    {formatAdaCompact(agentSimResult.protocol_fee_lovelace)})
                  </div>
                </div>
                <div className="stack-xs" style={{ display: "grid", gap: 6 }}>
                  {agentSimResult.checks.map((c) => (
                    <div
                      key={c.rule}
                      className="row-between"
                      style={{
                        flexWrap: "nowrap",
                        alignItems: "center",
                        padding: "8px 12px",
                        borderRadius: 12,
                        background: "var(--surface)",
                        fontSize: 12.5,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <strong className="mono" style={{ fontSize: 11.5 }}>{c.rule}</strong>
                        <div className="field-hint">{c.detail}</div>
                      </div>
                      <span className={`pill ${c.passed ? "ok" : "danger"}`} style={{ flexShrink: 0 }}>
                        {c.passed ? "OK" : "BLOQUEADO"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

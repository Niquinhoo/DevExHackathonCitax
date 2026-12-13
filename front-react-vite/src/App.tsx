import { useEffect, useState, useSyncExternalStore } from "react";
import { CreateVault } from "./components/CreateVault";
import { Dashboard } from "./components/Dashboard";
import {
  IconAudit,
  IconDownload,
  IconHome,
  IconPullRequest,
  IconShield,
  IconStream,
  IconVault,
} from "./components/Icons";
import { PayrollEscrow } from "./components/PayrollEscrow";
import { ProposalsInbox } from "./components/ProposalsInbox";
import { PublicAudit } from "./components/PublicAudit";
import { TryGuide } from "./components/TryGuide";
import { WalletBar } from "./components/WalletBar";
import { config } from "./config";
import { tr, useLang } from "./lib/i18n";
import {
  apiClient,
  getApiStatus,
  subscribeApiStatus,
  type ApiHealth,
  type CreateEscrowPayload,
  type CreateProposalPayload,
  type CreateStreamPayload,
  type CreateVaultPayload,
  type MilestoneEscrow,
  type PayrollStream,
  type Proposal,
  type Vault,
} from "./lib/api";
import { buildDemoFixtures, formatAdaCompact } from "./lib/citaxProtocol";
import {
  showVaultNotification,
  type BeforeInstallPromptEvent,
} from "./lib/pwa";
import type { ConnectedWalletSession } from "./lib/wallet";
import "./App.css";

type ActiveView = "dashboard" | "proposals" | "payroll" | "vaults" | "audit" | "try";

const TABS = [
  { id: "dashboard", label: "Inicio", Icon: IconHome },
  { id: "proposals", label: "Firmas", Icon: IconPullRequest },
  { id: "payroll", label: "Pagos", Icon: IconStream },
  { id: "vaults", label: "Bóvedas", Icon: IconVault },
] as const;

function parseInitialRoute(): { view: ActiveView; auditVaultId: string | null } {
  if (window.location.pathname === "/try" || window.location.pathname === "/try/") {
    return { view: "try", auditVaultId: null };
  }
  const match = window.location.pathname.match(/^\/audit\/([^/]+)$/);
  if (match) {
    return { view: "audit", auditVaultId: decodeURIComponent(match[1]) };
  }
  return { view: "dashboard", auditVaultId: null };
}

export default function App() {
  const lang = useLang();
  const initialRoute = parseInitialRoute();
  const [fixtures] = useState(() => buildDemoFixtures());

  const [view, setView] = useState<ActiveView>(initialRoute.view);
  const [auditVaultId, setAuditVaultId] = useState<string | null>(initialRoute.auditVaultId);

  const [apiHealth, setApiHealth] = useState<ApiHealth | null>(null);
  const apiStatus = useSyncExternalStore(subscribeApiStatus, getApiStatus);
  const [walletSession, setWalletSession] = useState<ConnectedWalletSession | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const [vaults, setVaults] = useState<Vault[]>(fixtures.vaults);
  const [selectedVaultId, setSelectedVaultId] = useState<string>(fixtures.vaults[0].id);
  const [proposals, setProposals] = useState<Proposal[]>(fixtures.proposals);
  const [streams, setStreams] = useState<PayrollStream[]>(fixtures.streams);
  const [escrows, setEscrows] = useState<MilestoneEscrow[]>(fixtures.escrows);

  // Capture PWA install prompt
  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  // Sync browser back/forward with /audit/:id
  useEffect(() => {
    const onPopState = () => {
      const next = parseInitialRoute();
      setView(next.view);
      setAuditVaultId(next.auditVaultId);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Hydrate from api-rust if online
  useEffect(() => {
    let active = true;
    apiClient
      .health()
      .then(async (health) => {
        if (!active) return;
        setApiHealth(health);
        const [vList, sList, eList] = await Promise.all([
          apiClient.listVaults(),
          apiClient.listStreams(),
          apiClient.listEscrows(),
        ]);
        if (!active) return;
        if (vList.length > 0) {
          setVaults(vList);
          setSelectedVaultId((prev) => (vList.some((v) => v.id === prev) ? prev : vList[0].id));
          const allProps = (
            await Promise.all(vList.map((v) => apiClient.listVaultProposals(v.id)))
          ).flat();
          if (active) setProposals(allProps);
        }
        if (sList.length > 0) setStreams(sList);
        if (eList.length > 0) setEscrows(eList);
      })
      .catch(() => {
        if (active) setApiHealth(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const activeVault = vaults.find((v) => v.id === selectedVaultId) ?? vaults[0];

  function navigate(nextView: ActiveView, targetAuditId?: string) {
    setView(nextView);
    if (nextView === "audit") {
      const vid = targetAuditId ?? activeVault?.id ?? "vault-citax-catalyst";
      setAuditVaultId(vid);
      window.history.pushState({}, "", `/audit/${encodeURIComponent(vid)}`);
    } else if (nextView === "try") {
      setAuditVaultId(null);
      if (window.location.pathname !== "/try") {
        window.history.pushState({}, "", "/try");
      }
    } else {
      setAuditVaultId(null);
      if (window.location.pathname !== "/") {
        window.history.pushState({}, "", "/");
      }
    }
  }

  async function handleInstallApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  // --- Mutations ---

  async function handleCreateVault(payload: CreateVaultPayload): Promise<Vault> {
    if (apiHealth) {
      const created = await apiClient.createVault(payload);
      setVaults((prev) => [created, ...prev]);
      return created;
    }
    const local: Vault = {
      id: payload.id ?? `vault-${Date.now().toString(36)}`,
      name: payload.name,
      kind: payload.kind,
      network: payload.network ?? config.network,
      wallet_address: payload.wallet_address,
      wallet_policy: payload.wallet_policy,
      wallet_token_name: payload.wallet_token_name ?? "",
      settings_policy: payload.settings_policy,
      admin_key_hash: payload.admin_key_hash ?? "",
      threshold: payload.threshold,
      members: payload.members,
      rules: payload.rules ?? {},
      tx_hash: payload.tx_hash ?? null,
      created_at_ms: Date.now(),
    };
    setVaults((prev) => [local, ...prev]);
    return local;
  }

  async function handleCreateProposal(
    vaultId: string,
    payload: CreateProposalPayload
  ): Promise<void> {
    let created: Proposal;
    if (apiHealth) {
      created = await apiClient.createProposal(vaultId, payload);
      setProposals((prev) => [created, ...prev]);
    } else {
      const vault = vaults.find((v) => v.id === vaultId);
      const signedBy = payload.signer_key_hash ? [payload.signer_key_hash.toLowerCase()] : [];
      const threshold = vault?.threshold ?? 1;
      const now = Date.now();
      created = {
        id: `prop-${now.toString(36)}`,
        vault_id: vaultId,
        kind: payload.kind,
        description: payload.description,
        recipient: payload.recipient,
        amount_lovelace: payload.amount_lovelace,
        fee_lovelace: payload.fee_lovelace ?? 0,
        tx_cbor: payload.tx_cbor,
        tx_hash: null,
        threshold,
        signed_by: signedBy,
        created_by: payload.created_by ?? "Operador",
        expires_at_ms: payload.expires_at_ms ?? now + 30 * 60_000,
        status: signedBy.length >= threshold ? "ready" : "pending",
        created_at_ms: now,
        updated_at_ms: now,
      };
      setProposals((prev) => [created, ...prev]);
    }

    void showVaultNotification(
      tr(lang, "Nueva aprobación multisig", "New multisig approval"),
      `${created.description} (${formatAdaCompact(created.amount_lovelace)}) · ${created.signed_by.length}/${created.threshold} ${tr(lang, "firmas", "signatures")}.`
    );
  }

  async function handleSignProposal(
    proposalId: string,
    signerKeyHash: string,
    txCbor: string
  ): Promise<void> {
    if (apiHealth) {
      const updated = await apiClient.signProposal(proposalId, signerKeyHash, txCbor);
      setProposals((prev) => prev.map((p) => (p.id === proposalId ? updated : p)));
      return;
    }
    setProposals((prev) =>
      prev.map((p) => {
        if (p.id !== proposalId) return p;
        if (p.signed_by.some((s) => s.toLowerCase() === signerKeyHash.toLowerCase())) return p;
        const nextSigned = [...p.signed_by, signerKeyHash.toLowerCase()];
        return {
          ...p,
          tx_cbor: txCbor,
          signed_by: nextSigned,
          status: nextSigned.length >= p.threshold ? "ready" : "pending",
          updated_at_ms: Date.now(),
        };
      })
    );
  }

  async function handleSubmitProposal(proposalId: string, txHash: string): Promise<void> {
    if (apiHealth) {
      const updated = await apiClient.markProposalSubmitted(proposalId, txHash);
      setProposals((prev) => prev.map((p) => (p.id === proposalId ? updated : p)));
      return;
    }
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposalId
          ? { ...p, status: "submitted", tx_hash: txHash, updated_at_ms: Date.now() }
          : p
      )
    );
  }

  async function handleCreateStream(payload: CreateStreamPayload): Promise<void> {
    if (apiHealth) {
      const created = await apiClient.createStream(payload);
      setStreams((prev) => [created, ...prev]);
      return;
    }
    const local: PayrollStream = {
      id: `stream-${Date.now().toString(36)}`,
      vault_id: payload.vault_id,
      beneficiary_alias: payload.beneficiary_alias,
      beneficiary_address: payload.beneficiary_address,
      beneficiary_key_hash: payload.beneficiary_key_hash,
      locker_key_hash: payload.locker_key_hash ?? "",
      total_lovelace: payload.total_lovelace,
      start_time_ms: payload.start_time_ms,
      end_time_ms: payload.end_time_ms,
      recovery_time_ms: payload.recovery_time_ms,
      tx_hash: payload.tx_hash,
      output_index: payload.output_index ?? 0,
      status: "active",
      created_at_ms: Date.now(),
    };
    setStreams((prev) => [local, ...prev]);
  }

  async function handleClaimStream(streamId: string): Promise<void> {
    if (apiHealth) {
      const updated = await apiClient.updateStreamStatus(streamId, "claimed");
      setStreams((prev) => prev.map((s) => (s.id === streamId ? updated : s)));
      return;
    }
    setStreams((prev) =>
      prev.map((s) => (s.id === streamId ? { ...s, status: "claimed" } : s))
    );
  }

  async function handleCreateEscrow(payload: CreateEscrowPayload): Promise<void> {
    if (apiHealth) {
      const created = await apiClient.createEscrow(payload);
      setEscrows((prev) => [created, ...prev]);
      return;
    }
    const local: MilestoneEscrow = {
      id: `escrow-${Date.now().toString(36)}`,
      vault_id: payload.vault_id,
      title: payload.title,
      milestone_hash: payload.milestone_hash,
      payer: payload.payer,
      payee_alias: payload.payee_alias,
      payee_address: payload.payee_address,
      arbiter: payload.arbiter,
      amount_lovelace: payload.amount_lovelace,
      deadline_ms: payload.deadline_ms,
      tx_hash: payload.tx_hash,
      output_index: payload.output_index ?? 0,
      status: "locked",
      settle_tx_hash: null,
      created_at_ms: Date.now(),
    };
    setEscrows((prev) => [local, ...prev]);
  }

  async function handleSettleEscrow(
    escrowId: string,
    action: "approved" | "refunded",
    txHash?: string
  ): Promise<void> {
    // Demo settlements get a placeholder hash; live ones pass the submitted tx.
    const settleHash = txHash ?? `${Date.now().toString(16).padStart(64, "e").slice(0, 64)}`;
    if (apiHealth) {
      const updated = await apiClient.updateEscrowStatus(escrowId, action, settleHash);
      setEscrows((prev) => prev.map((e) => (e.id === escrowId ? updated : e)));
      return;
    }
    setEscrows((prev) =>
      prev.map((e) =>
        e.id === escrowId ? { ...e, status: action, settle_tx_hash: settleHash } : e
      )
    );
  }

  const walletBar = (
    <WalletBar
      session={walletSession}
      onSessionChange={setWalletSession}
      apiHealth={apiHealth}
      installPrompt={installPrompt}
      onInstallApp={handleInstallApp}
    />
  );

  const pendingForActive = proposals.filter(
    (p) => p.vault_id === activeVault?.id && (p.status === "pending" || p.status === "ready")
  ).length;

  const tabLabel: Record<string, string> = {
    dashboard: tr(lang, "Inicio", "Home"),
    proposals: tr(lang, "Firmas", "Signatures"),
    payroll: tr(lang, "Pagos", "Payments"),
    vaults: tr(lang, "Bóvedas", "Vaults"),
  };

  const viewTitle: Record<ActiveView, string> = {
    dashboard: tr(lang, "Resumen de tesorería", "Treasury Overview"),
    proposals: tr(lang, "Bandeja de firmas multisig", "Multisig Signatures"),
    payroll: tr(lang, "Nómina Vesting y Escrows", "Streaming Payroll & Escrows"),
    vaults: tr(lang, "Bóvedas y Smart Accounts", "Vaults & Smart Accounts"),
    audit: tr(lang, "Auditoría pública", "Public Audit"),
    try: tr(lang, "Recorrido guiado (2 min)", "2-Minute Guided Tour"),
  };

  return (
    <div className="app-shell">
      <aside className="desktop-sidebar" aria-label={tr(lang, "Navegación principal", "Main navigation")}>
        <button type="button" className="sidebar-brand" onClick={() => navigate("dashboard")}>
          <span className="brand-mark">
            <IconVault size={16} />
          </span>
          <span className="sidebar-brand-text">
            <span className="brand-name">Citax Vault</span>
            <span className="sidebar-network">{config.network}</span>
          </span>
        </button>

        <nav className="sidebar-nav" aria-label="Secciones">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`sidebar-item ${view === id ? "active" : ""}`}
              aria-current={view === id ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              <Icon size={18} />
              <span>{tabLabel[id] ?? label}</span>
              {id === "proposals" && pendingForActive > 0 && (
                <span className="sidebar-badge" aria-label={`${pendingForActive} ${tr(lang, "por firmar", "to sign")}`}>
                  {pendingForActive}
                </span>
              )}
            </button>
          ))}
          <button
            type="button"
            className={`sidebar-item ${view === "audit" ? "active" : ""}`}
            aria-current={view === "audit" ? "page" : undefined}
            onClick={() => navigate("audit", activeVault?.id)}
          >
            <IconAudit size={18} />
            <span>{tr(lang, "Auditoría", "Audit")}</span>
          </button>
          <button
            type="button"
            className={`sidebar-item ${view === "try" ? "active" : ""}`}
            aria-current={view === "try" ? "page" : undefined}
            onClick={() => navigate("try")}
          >
            <IconShield size={18} />
            <span>{tr(lang, "Probar (2 min)", "Try Tour (2m)")}</span>
          </button>
        </nav>

        <div className="sidebar-vaults">
          <span className="sidebar-section-label">{tr(lang, "Bóvedas", "Vaults")}</span>
          <div className="sidebar-vault-list">
            {vaults.map((v) => {
              const isCurrent = v.id === activeVault?.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  className={`sidebar-vault-btn ${isCurrent ? "active" : ""}`}
                  onClick={() => {
                    setSelectedVaultId(v.id);
                    if (view === "audit") navigate("audit", v.id);
                  }}
                >
                  <span className={`status-dot ${isCurrent ? "primary" : ""}`} />
                  <span className="sidebar-vault-name">{v.name}</span>
                  <span className="sidebar-vault-meta">
                    {v.threshold}/{v.members.length}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="sidebar-footer">
          {installPrompt && (
            <button type="button" className="btn btn-sm sidebar-install-btn" onClick={() => void handleInstallApp()}>
              <IconDownload size={14} />
              Instalar app (PWA)
            </button>
          )}
          <div className="sidebar-status">
            <span className={`status-dot ${apiStatus === "waking" ? "primary" : "ok"}`} />
            <span>
              {apiStatus === "waking"
                ? tr(lang, "Conectando con la API...", "Connecting to API...")
                : `Cardano ${config.network} · PWA`}
            </span>
          </div>
        </div>
      </aside>

      <div className="desktop-main">
        <main className="wallet-canvas">
          <header className="desktop-topbar">
            <div className="desktop-topbar-title">
              <span className="desktop-topbar-kicker">{activeVault?.name ?? "Citax Vault"}</span>
              <span className="desktop-topbar-heading">{viewTitle[view]}</span>
            </div>
            {walletBar}
          </header>

          {apiStatus === "waking" && (
            <div className="note-box" role="status" aria-live="polite" style={{ marginBottom: 12 }}>
              {tr(
                lang,
                "Conectando con la API… despertando servidor en cold start (reintentando automáticamente).",
                "Connecting to API… waking server from cold start (retrying automatically).",
              )}
            </div>
          )}

          {view !== "dashboard" && (
            <header className="app-top">
              <button type="button" className="brand-group" onClick={() => navigate("dashboard")}>
                <span className="brand-mark">
                  <IconVault size={16} />
                </span>
                <span className="brand-name">Citax Vault</span>
              </button>
              {walletBar}
            </header>
          )}
          {view === "dashboard" && activeVault && (
            <Dashboard
              vaults={vaults}
              vault={activeVault}
              onSelectVault={setSelectedVaultId}
              proposals={proposals}
              streams={streams}
              escrows={escrows}
              walletSession={walletSession}
              onCreateProposal={handleCreateProposal}
              onOpenAudit={(vid) => navigate("audit", vid)}
              onOpenInbox={() => navigate("proposals")}
              onOpenPayroll={() => navigate("payroll")}
              walletBar={walletBar}
            />
          )}

          {view === "proposals" && activeVault && (
            <ProposalsInbox
              vault={activeVault}
              proposals={proposals}
              walletSession={walletSession}
              onSignProposal={handleSignProposal}
              onSubmitProposal={handleSubmitProposal}
            />
          )}

          {view === "payroll" && activeVault && (
            <PayrollEscrow
              vault={activeVault}
              streams={streams}
              escrows={escrows}
              walletSession={walletSession}
              onCreateStream={handleCreateStream}
              onClaimStream={handleClaimStream}
              onCreateEscrow={handleCreateEscrow}
              onSettleEscrow={handleSettleEscrow}
              onCreateProposal={handleCreateProposal}
            />
          )}

          {view === "vaults" && (
            <CreateVault
              vaults={vaults}
              activeVaultId={activeVault?.id ?? ""}
              onSelectVault={(id) => {
                setSelectedVaultId(id);
                navigate("dashboard");
              }}
              onOpenAudit={(id) => navigate("audit", id)}
              walletSession={walletSession}
              onCreateVault={handleCreateVault}
              onCreatedSuccess={(created) => {
                setSelectedVaultId(created.id);
                navigate("dashboard");
              }}
            />
          )}

          {view === "audit" && (
            <PublicAudit
              vaultId={auditVaultId ?? activeVault?.id ?? "vault-citax-catalyst"}
              fallbackVault={
                vaults.find((v) => v.id === (auditVaultId ?? activeVault?.id)) ?? activeVault
              }
              fallbackProposals={proposals}
              fallbackStreams={streams}
              fallbackEscrows={escrows}
              walletSession={walletSession}
              onBack={() => navigate("dashboard")}
            />
          )}

          {view === "try" && (
            <TryGuide
              vaults={vaults}
              walletSession={walletSession}
              onSelectVault={(id) => setSelectedVaultId(id)}
              onOpenDashboard={() => navigate("dashboard")}
              onOpenPayroll={() => navigate("payroll")}
              onOpenVaults={() => navigate("vaults")}
              onOpenAudit={(id) => navigate("audit", id)}
            />
          )}
        </main>
      </div>

      <nav className="mobile-nav" aria-label={tr(lang, "Navegación principal", "Main navigation")}>
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`mobile-tab ${view === id ? "active" : ""}`}
            aria-current={view === id ? "page" : undefined}
            onClick={() => navigate(id)}
          >
            <span className="nav-icon">
              <Icon size={22} />
            </span>
            <span>{tabLabel[id] ?? label}</span>
            {id === "proposals" && pendingForActive > 0 && (
              <span className="mobile-badge" aria-label={`${pendingForActive} ${tr(lang, "por firmar", "to sign")}`}>
                {pendingForActive}
              </span>
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}

import { useEffect, useState } from "react";
import { CreateVault } from "./components/CreateVault";
import { Dashboard } from "./components/Dashboard";
import {
  IconAudit,
  IconPlus,
  IconPullRequest,
  IconStream,
  IconVault,
} from "./components/Icons";
import { PayrollEscrow } from "./components/PayrollEscrow";
import { ProposalsInbox } from "./components/ProposalsInbox";
import { PublicAudit } from "./components/PublicAudit";
import { WalletBar } from "./components/WalletBar";
import { config } from "./config";
import {
  apiClient,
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
import { buildDemoFixtures } from "./lib/citaxProtocol";
import type { ConnectedWalletSession } from "./lib/wallet";
import "./App.css";

type ActiveView = "dashboard" | "proposals" | "payroll" | "create" | "audit";

function parseInitialRoute(): { view: ActiveView; auditVaultId: string | null } {
  const match = window.location.pathname.match(/^\/audit\/([^/]+)$/);
  if (match) {
    return { view: "audit", auditVaultId: decodeURIComponent(match[1]) };
  }
  return { view: "dashboard", auditVaultId: null };
}

export default function App() {
  const initialRoute = parseInitialRoute();
  const [fixtures] = useState(() => buildDemoFixtures());

  const [view, setView] = useState<ActiveView>(initialRoute.view);
  const [auditVaultId, setAuditVaultId] = useState<string | null>(initialRoute.auditVaultId);

  const [apiHealth, setApiHealth] = useState<ApiHealth | null>(null);
  const [walletSession, setWalletSession] = useState<ConnectedWalletSession | null>(null);

  const [vaults, setVaults] = useState<Vault[]>(fixtures.vaults);
  const [selectedVaultId, setSelectedVaultId] = useState<string>(fixtures.vaults[0].id);
  const [proposals, setProposals] = useState<Proposal[]>(fixtures.proposals);
  const [streams, setStreams] = useState<PayrollStream[]>(fixtures.streams);
  const [escrows, setEscrows] = useState<MilestoneEscrow[]>(fixtures.escrows);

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

  // Hydrate from api-rust if online (graceful fallback to interactive preview fixtures if offline)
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
    } else {
      setAuditVaultId(null);
      if (window.location.pathname !== "/") {
        window.history.pushState({}, "", "/");
      }
    }
  }

  // --- Mutations (live api-rust + seamless local fallback) ---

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
    if (apiHealth) {
      const created = await apiClient.createProposal(vaultId, payload);
      setProposals((prev) => [created, ...prev]);
      return;
    }
    const vault = vaults.find((v) => v.id === vaultId);
    const signedBy = payload.signer_key_hash ? [payload.signer_key_hash.toLowerCase()] : [];
    const threshold = vault?.threshold ?? 1;
    const now = Date.now();
    const local: Proposal = {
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
    setProposals((prev) => [local, ...prev]);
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
    action: "approved" | "refunded"
  ): Promise<void> {
    const settleHash = `${Date.now().toString(16).padStart(64, "e").slice(0, 64)}`;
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

  const pendingForActive = proposals.filter(
    (p) => p.vault_id === activeVault?.id && (p.status === "pending" || p.status === "ready")
  ).length;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <span className="brand-mark">
              <IconVault size={17} />
            </span>
            <div className="brand-title">
              <span className="brand-name">Citax Vault</span>
              <span className="brand-sub">Cardano Programmable Treasury</span>
            </div>
          </div>

          <nav className="nav-tabs" aria-label="Navegación principal">
            <button
              type="button"
              className={`nav-tab ${view === "dashboard" ? "active" : ""}`}
              onClick={() => navigate("dashboard")}
            >
              <IconVault size={14} /> Dashboard
            </button>
            <button
              type="button"
              className={`nav-tab ${view === "proposals" ? "active" : ""}`}
              onClick={() => navigate("proposals")}
            >
              <IconPullRequest size={14} /> Bandeja PRs
              {pendingForActive > 0 && <span className="nav-tab-badge">{pendingForActive}</span>}
            </button>
            <button
              type="button"
              className={`nav-tab ${view === "payroll" ? "active" : ""}`}
              onClick={() => navigate("payroll")}
            >
              <IconStream size={14} /> Nómina & Escrows
            </button>
            <button
              type="button"
              className={`nav-tab ${view === "create" ? "active" : ""}`}
              onClick={() => navigate("create")}
            >
              <IconPlus size={14} /> Nueva Bóveda
            </button>
            <button
              type="button"
              className={`nav-tab ${view === "audit" ? "active" : ""}`}
              onClick={() => navigate("audit", activeVault?.id)}
            >
              <IconAudit size={14} /> /audit
            </button>
          </nav>

          <WalletBar
            session={walletSession}
            onSessionChange={setWalletSession}
            apiHealth={apiHealth}
          />
        </div>
      </header>

      <main className="page-wrap">
        {/* Vault Switcher Strip (hidden on create & public standalone audit) */}
        {view !== "create" && view !== "audit" && vaults.length > 0 && (
          <div className="vault-bar">
            <div className="vault-bar-left">
              <span className="field-hint" style={{ fontWeight: 600, textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Bóveda activa
              </span>
              {vaults.map((v) => {
                const isSelected = v.id === activeVault.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    className={`btn btn-sm ${isSelected ? "btn-primary" : ""}`}
                    onClick={() => setSelectedVaultId(v.id)}
                  >
                    {v.name}
                    <span
                      className="pill"
                      style={
                        isSelected
                          ? { background: "rgba(255,255,255,0.22)", color: "#FFFFFF" }
                          : undefined
                      }
                    >
                      {v.threshold}/{v.members.length}
                    </span>
                  </button>
                );
              })}
            </div>
            <button type="button" className="btn btn-sm" onClick={() => navigate("create")}>
              <IconPlus size={13} /> Crear otra
            </button>
          </div>
        )}

        {view === "create" && (
          <CreateVault
            walletSession={walletSession}
            onCreateVault={handleCreateVault}
            onCreatedSuccess={(created) => {
              setSelectedVaultId(created.id);
              navigate("dashboard");
            }}
          />
        )}

        {view === "dashboard" && activeVault && (
          <Dashboard
            vault={activeVault}
            proposals={proposals}
            walletSession={walletSession}
            onCreateProposal={handleCreateProposal}
            onOpenAudit={(vid) => navigate("audit", vid)}
            onOpenInbox={() => navigate("proposals")}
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
            onBack={() => navigate("dashboard")}
          />
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>
            <strong>Citax Vault</strong> · ContractsLibrary v0.2.0 +{" "}
            <code className="mono">protocol_fee_guard</code> +{" "}
            <code className="mono">milestone_escrow</code>
          </span>
          <span>
            Cardano DevX Hackathon 2026 · Red: <strong>{config.network}</strong> · Provider:{" "}
            <strong>{config.provider}</strong>
          </span>
        </div>
      </footer>
    </div>
  );
}

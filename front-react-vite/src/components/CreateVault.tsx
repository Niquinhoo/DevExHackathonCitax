import { useState } from "react";
import { config } from "../config";
import type { CreateVaultPayload, Vault, VaultMember } from "../lib/api";
import {
  DEFAULT_PROTOCOL_FEE_BPS,
  MAX_INLINE_EXTRA_GUARDRAILS,
  VAULT_PRESETS,
  estimateInlineScriptBudget,
  shortHash,
  type VaultPreset,
} from "../lib/citaxProtocol";
import {
  errorMessage,
  liveBlocker,
  liveCreateVault,
  paymentKeyHash,
  saveVaultDeployment,
} from "../lib/citax";
import type { ConnectedWalletSession } from "../lib/wallet";
import {
  IconAudit,
  IconCheck,
  IconChevronDown,
  IconPlus,
  IconVault,
  IconX,
} from "./Icons";
import { StakingYieldCard } from "./StakingYieldCard";
import { tr, useLang } from "../lib/i18n";

interface CreateVaultProps {
  vaults: Vault[];
  activeVaultId: string;
  onSelectVault: (id: string) => void;
  onOpenAudit: (id: string) => void;
  walletSession: ConnectedWalletSession | null;
  onCreateVault: (payload: CreateVaultPayload) => Promise<Vault>;
  onCreatedSuccess: (vault: Vault) => void;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Members may be entered as a key hash or as their wallet address. */
function toKeyHash(raw: string): string {
  const v = raw.trim().toLowerCase();
  return v.startsWith("addr") ? paymentKeyHash(v) : v;
}

function randomHex(len: number): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * 16)];
  }
  return out;
}

export function CreateVault({
  vaults,
  activeVaultId,
  onSelectVault,
  onOpenAudit,
  walletSession,
  onCreateVault,
  onCreatedSuccess,
}: CreateVaultProps) {
  const lang = useLang();
  const [preset, setPreset] = useState<VaultPreset | null>(null);
  const [name, setName] = useState("");
  const [threshold, setThreshold] = useState<number>(2);
  const [members, setMembers] = useState<VaultMember[]>([]);
  const [perTxAda, setPerTxAda] = useState("");
  const [periodAda, setPeriodAda] = useState("");
  const [cooldownMin, setCooldownMin] = useState("");
  const [allowListRaw, setAllowListRaw] = useState("");
  const [feeCapAda, setFeeCapAda] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState("");
  // Live vaults need real co-signers: no placeholder key hashes.
  const liveReady = walletSession !== null && !liveBlocker(walletSession);
  const periodMs = preset?.rules.period_ms ?? DAY_MS;

  function openPreset(next: VaultPreset) {
    setPreset(next);
    setName(next.name);
    setThreshold(next.defaultThreshold);
    setMembers(
      next.defaultMembers.map((m, idx) => ({
        alias: m.alias,
        role: m.role,
        key_hash:
          idx === 0 && walletSession
            ? walletSession.paymentKeyHash
            : liveReady
              ? ""
              : `${(idx + 1).toString(16).repeat(4)}a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e`,
      }))
    );
    setPerTxAda(
      next.rules.per_tx_limit_lovelace ? String(next.rules.per_tx_limit_lovelace / 1_000_000) : ""
    );
    setPeriodAda(
      next.rules.period_limit_lovelace ? String(next.rules.period_limit_lovelace / 1_000_000) : ""
    );
    setCooldownMin(next.rules.cooldown_ms ? String(next.rules.cooldown_ms / 60_000) : "");
    setAllowListRaw("");
    setFeeCapAda(next.rules.fee_cap_lovelace ? String(next.rules.fee_cap_lovelace / 1_000_000) : "");
    setError("");
  }

  function updateMember(index: number, patch: Partial<VaultMember>) {
    setMembers((prev) => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  }

  const typedAllowList = allowListRaw
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  // The proposer pays the tx fee, so its change output must be allowlisted too.
  const parsedAllowList =
    liveReady && typedAllowList.length > 0 && !typedAllowList.includes(walletSession.changeAddress)
      ? [...typedAllowList, walletSession.changeAddress]
      : typedAllowList;

  const currentRulesPreview = {
    per_tx_limit_lovelace: perTxAda ? Math.round(Number(perTxAda) * 1_000_000) : null,
    period_limit_lovelace: periodAda ? Math.round(Number(periodAda) * 1_000_000) : null,
    period_ms: periodAda ? periodMs : null,
    cooldown_ms: cooldownMin ? Math.round(Number(cooldownMin) * 60_000) : null,
    fee_cap_lovelace: feeCapAda ? Math.round(Number(feeCapAda) * 1_000_000) : null,
    protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
    allow_list: parsedAllowList,
  };
  const inlineBudget = estimateInlineScriptBudget(currentRulesPreview);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!preset) return;
    setError("");
    if (!name.trim()) return;

    const payload: CreateVaultPayload = {
      name: name.trim(),
      kind: preset.kind,
      network: config.network,
      wallet_address: `addr_test1wq${randomHex(42)}`,
      wallet_policy: randomHex(56),
      wallet_token_name: "63697461782d7661756c74",
      settings_policy: randomHex(56),
      admin_key_hash: walletSession?.paymentKeyHash ?? members[0]?.key_hash ?? randomHex(56),
      threshold,
      members,
      rules: currentRulesPreview,
    };

    setSubmitting(true);
    try {
      // api-rust and the Firmas inbox match signers by key hash.
      payload.members = members.map((m) => ({ ...m, key_hash: toKeyHash(m.key_hash) }));
      let deployment = null;
      if (walletSession && !liveBlocker(walletSession)) {
        // Live: WalletConfig + Smart Wallet mint, then register the real script address.
        const live = await liveCreateVault(
          walletSession,
          { members: payload.members.map((m) => m.key_hash), threshold, rules: payload.rules ?? {} },
          setStep,
        );
        deployment = live.deployment;
        Object.assign(payload, {
          wallet_address: live.address,
          wallet_policy: live.walletPolicy,
          wallet_token_name: live.deployment.walletTokenName,
          settings_policy: live.settingsPolicy,
          admin_key_hash: live.deployment.adminKeyHash,
          tx_hash: live.txHash,
        });
      }
      const created = await onCreateVault(payload);
      if (deployment) saveVaultDeployment(created.id, deployment);
      setPreset(null);
      onCreatedSuccess(created);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
      setStep("");
    }
  }

  return (
    <div className="stack-md">
      <div className="view-header">
        <div>
          <h1 className="view-title">{tr(lang, "Mis bóvedas", "My vaults")}</h1>
          <span className="field-hint">
            {tr(lang, "Cambiá de cuenta o creá una nueva desde un preset en 1 clic", "Switch account or create a new one from a preset in 1 click")}
          </span>
        </div>
      </div>

      {/* Existing Vaults */}
      <section className="section-card">
        <div className="section-card-head">
          <h2 className="section-card-title">
            {tr(lang, "Cuentas activas", "Active Vaults")} ({vaults.length})
          </h2>
        </div>
        {vaults.map((v) => {
          const isCurrent = v.id === activeVaultId;
          return (
            <div key={v.id} className="list-row">
              <div
                className="row-main"
                style={{ cursor: "pointer" }}
                onClick={() => onSelectVault(v.id)}
              >
                <span className={`row-icon ${isCurrent ? "cobalt" : ""}`}>
                  <IconVault size={16} />
                </span>
                <div className="row-text">
                  <span className="row-title">
                    {v.name}{" "}
                    {isCurrent && (
                      <span className="pill cobalt" style={{ marginLeft: 6 }}>
                        <IconCheck size={11} /> {tr(lang, "Activa", "Active")}
                      </span>
                    )}
                  </span>
                  <span className="row-sub">
                    {v.threshold} {tr(lang, "de", "of")} {v.members.length}{" "}
                    {tr(lang, "firmas", "signers")} · {shortHash(v.wallet_address, 12, 8)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onOpenAudit(v.id)}
              >
                <IconAudit size={14} />
                {tr(lang, "Auditar", "Audit")}
              </button>
            </div>
          );
        })}
      </section>

      {/* 3 Presets in 1 Click */}
      <div className="stack-sm">
        <div className="section-card-head">
          <h2 className="section-card-title">
            {tr(lang, "Crear una bóveda", "Create a Vault")}
          </h2>
        </div>
        <div className="grid-3">
          {VAULT_PRESETS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="preset-card"
              onClick={() => openPreset(item)}
            >
              <span className="pill cobalt">
                {item.kind === "treasury"
                  ? tr(lang, "Multisig M-de-N", "Multisig M-of-N")
                  : tr(lang, "Smart Card 1-de-1", "Smart Card 1-of-1")}
              </span>
              <strong style={{ fontSize: 15 }}>{tr(lang, item.name, item.nameEn)}</strong>
              <span className="field-hint">{tr(lang, item.tagline, item.taglineEn)}</span>
              <span
                style={{
                  marginTop: "auto",
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "var(--primary)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                }}
              >
                <IconPlus size={13} /> {tr(lang, "Configurar", "Configure")}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Self-Funding Staked Treasury (Cardano native staking advantage) */}
      <StakingYieldCard />

      {/* Create Sheet */}
      {preset && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreset(null);
          }}
        >
          <form className="sheet-card" onSubmit={handleSubmit}>
            <div className="row-between">
              <div>
                <span className="kicker">{tr(lang, preset.kicker, preset.kickerEn)}</span>
                <h2>{tr(lang, preset.name, preset.nameEn)}</h2>
              </div>
              <button
                type="button"
                className="icon-circle-btn"
                onClick={() => setPreset(null)}
                aria-label={tr(lang, "Cerrar", "Close")}
              >
                <IconX size={14} />
              </button>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="vName">Nombre</label>
                <input
                  id="vName"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="vTh">
                  {tr(lang, "Quórum (M de", "Quorum (M of")} {members.length})
                </label>
                <input
                  id="vTh"
                  type="number"
                  min={1}
                  max={members.length}
                  className="input tabular"
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value) || 1)}
                  required
                />
              </div>
            </div>

            <div className="stack-xs">
              <div className="row-between">
                <label style={{ fontSize: 12, fontWeight: 600 }}>Firmantes</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setMembers((prev) => [
                      ...prev,
                      { alias: `${tr(lang, "Firmante", "Signer")} ${prev.length + 1}`, role: "signer", key_hash: liveReady ? "" : randomHex(56) },
                    ])
                  }
                >
                  <IconPlus size={12} /> Agregar
                </button>
              </div>
              {members.map((m, idx) => (
                <div
                  key={idx}
                  style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: 6 }}
                >
                  <input
                    className="input"
                    value={m.alias}
                    onChange={(e) => updateMember(idx, { alias: e.target.value })}
                  />
                  <input
                    className="input mono"
                    style={{ fontSize: 11.5 }}
                    value={m.key_hash}
                    placeholder={tr(lang, "Key hash o dirección addr_test1…", "Key hash or addr_test1… address")}
                    required={liveReady}
                    onChange={(e) => updateMember(idx, { key_hash: e.target.value })}
                  />
                </div>
              ))}
            </div>

            <details className="tech-details">
              <summary>
                <span className="row-wrap" style={{ gap: 8 }}>
                  <span>{tr(lang, "Límites y guardrails on-chain", "On-chain limits & guardrails")}</span>
                  <span className={`pill ${inlineBudget.fitsInlineL1 ? "ok" : "danger"}`}>
                    {(inlineBudget.estimatedTxBytes / 1024).toFixed(1)} / 16 KB L1
                  </span>
                </span>
                <IconChevronDown size={14} />
              </summary>
              <div className="tech-details-body">
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="pTx">{tr(lang, "Tope por tx (ADA)", "Per-tx cap (ADA)")}</label>
                    <input
                      id="pTx"
                      type="number"
                      min={0}
                      className="input tabular"
                      value={perTxAda}
                      onChange={(e) => setPerTxAda(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="pPer">
                      {tr(lang, "Tope cada", "Cap every")} {Math.round(periodMs / DAY_MS)}{" "}
                      {periodMs === DAY_MS ? tr(lang, "día", "day") : tr(lang, "días", "days")} (ADA)
                    </label>
                    <input
                      id="pPer"
                      type="number"
                      min={0}
                      className="input tabular"
                      value={periodAda}
                      onChange={(e) => setPeriodAda(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="pCool">{tr(lang, "Cooldown (minutos)", "Cooldown (minutes)")}</label>
                    <input
                      id="pCool"
                      type="number"
                      min={0}
                      className="input tabular"
                      value={cooldownMin}
                      onChange={(e) => setCooldownMin(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="pFeeCap">{tr(lang, "Tope fee de red (ADA)", "Network fee cap (ADA)")}</label>
                    <input
                      id="pFeeCap"
                      type="number"
                      min={0}
                      step="any"
                      className="input tabular"
                      value={feeCapAda}
                      onChange={(e) => setFeeCapAda(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="pAllow">{tr(lang, "Allowlist (1 dirección por línea)", "Allowlist (1 address per line)")}</label>
                  <textarea
                    id="pAllow"
                    className="textarea mono"
                    style={{ fontSize: 11.5, minHeight: 56 }}
                    value={allowListRaw}
                    onChange={(e) => setAllowListRaw(e.target.value)}
                  />
                  {liveReady && typedAllowList.length > 0 && (
                    <span className="field-hint">
                      {tr(
                        lang,
                        "Se agrega tu dirección: el cambio de cada transacción también debe estar en la allowlist.",
                        "Your address is added: each transaction's change output must also be in the allowlist.",
                      )}
                    </span>
                  )}
                </div>
              </div>
            </details>

            {preset.kind === "treasury" && (
              <details className="tech-details">
                <summary>
                  <span>{tr(lang, "Calculadora Self-Funding Staked Treasury (~3% APY)", "Self-Funding Staked Treasury calculator (~3% APY)")}</span>
                  <IconChevronDown size={14} />
                </summary>
                <div className="tech-details-body">
                  <StakingYieldCard compact defaultBalanceAda={60_000} />
                </div>
              </details>
            )}

            {!inlineBudget.fitsInlineL1 && (
              <div className="note-box danger">
                {tr(
                  lang,
                  `Seleccionaste ${inlineBudget.extraRulesCount} guardrails adicionales (~${(inlineBudget.estimatedTxBytes / 1024).toFixed(1)} KB). Cardano L1 admite hasta ${MAX_INLINE_EXTRA_GUARDRAILS} guardrails inline + protocol_fee_guard (16 KB máx. sin CIP-33). Dejá vacíos los demás campos para crear on-chain.`,
                  `You selected ${inlineBudget.extraRulesCount} extra guardrails (~${(inlineBudget.estimatedTxBytes / 1024).toFixed(1)} KB). Cardano L1 allows up to ${MAX_INLINE_EXTRA_GUARDRAILS} inline guardrails + protocol_fee_guard (16 KB max without CIP-33). Leave the other fields empty to create on-chain.`,
                )}
              </div>
            )}
            <p className={`mode-line${liveBlocker(walletSession) ? "" : " live"}`}>
              {liveBlocker(walletSession)
                ? `${tr(lang, "Modo demo", "Demo mode")}: ${liveBlocker(walletSession)}`
                : tr(
                    lang,
                    "Se crea on-chain en dos transacciones: configuración de firmantes y bóveda.",
                    "Created on-chain in two transactions: signer configuration and vault.",
                  )}
            </p>
            {step && <div className="note-box">{step}</div>}
            {error && <div className="note-box danger">{error}</div>}

            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting || !walletSession || !inlineBudget.fitsInlineL1}
              title={
                !walletSession
                  ? tr(lang, "Conectá Lace o Eternl en Preprod para crear una bóveda on-chain", "Connect Lace or Eternl on Preprod to create a vault on-chain")
                  : undefined
              }
            >
              {submitting
                ? tr(lang, "Creando bóveda...", "Creating vault...")
                : !walletSession
                  ? tr(lang, "Conectá wallet para crear", "Connect wallet to create")
                  : tr(lang, "Crear bóveda", "Create vault")}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import { config } from "../config";
import type { CreateVaultPayload, Vault, VaultMember } from "../lib/api";
import {
  DEFAULT_PROTOCOL_FEE_BPS,
  VAULT_PRESETS,
  type VaultPreset,
} from "../lib/citaxProtocol";
import type { ConnectedWalletSession } from "../lib/wallet";
import { IconCheck, IconPlus, IconShield, IconVault, IconX } from "./Icons";

interface CreateVaultProps {
  walletSession: ConnectedWalletSession | null;
  onCreateVault: (payload: CreateVaultPayload) => Promise<Vault>;
  onCreatedSuccess: (vault: Vault) => void;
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
  walletSession,
  onCreateVault,
  onCreatedSuccess,
}: CreateVaultProps) {
  const [preset, setPreset] = useState<VaultPreset>(VAULT_PRESETS[0]);
  const [name, setName] = useState("Citax Startup Treasury");
  const [threshold, setThreshold] = useState<number>(VAULT_PRESETS[0].defaultThreshold);
  const [members, setMembers] = useState<VaultMember[]>(() =>
    VAULT_PRESETS[0].defaultMembers.map((m, idx) => ({
      alias: m.alias,
      role: m.role,
      key_hash:
        idx === 0 && walletSession
          ? walletSession.paymentKeyHash
          : `${(idx + 1).toString(16).repeat(4)}a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e`,
    }))
  );
  const [perTxAda, setPerTxAda] = useState<string>(
    String((VAULT_PRESETS[0].rules.per_tx_limit_lovelace ?? 0) / 1_000_000)
  );
  const [periodAda, setPeriodAda] = useState<string>(
    VAULT_PRESETS[0].rules.period_limit_lovelace
      ? String(VAULT_PRESETS[0].rules.period_limit_lovelace / 1_000_000)
      : ""
  );
  const [cooldownMin, setCooldownMin] = useState<string>(
    VAULT_PRESETS[0].rules.cooldown_ms ? String(VAULT_PRESETS[0].rules.cooldown_ms / 60_000) : ""
  );
  const [feeCapAda, setFeeCapAda] = useState<string>(
    String((VAULT_PRESETS[0].rules.fee_cap_lovelace ?? 2_500_000) / 1_000_000)
  );
  const [allowListRaw, setAllowListRaw] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function applyPreset(next: VaultPreset) {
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
    setFeeCapAda(next.rules.fee_cap_lovelace ? String(next.rules.fee_cap_lovelace / 1_000_000) : "");
    setError("");
  }

  function updateMember(index: number, patch: Partial<VaultMember>) {
    setMembers((prev) => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  }

  function addMember() {
    setMembers((prev) => [
      ...prev,
      {
        alias: `Firmante ${prev.length + 1}`,
        role: "signer",
        key_hash: randomHex(56),
      },
    ]);
  }

  function removeMember(index: number) {
    setMembers((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((_, i) => i !== index);
      if (threshold > next.length) setThreshold(next.length);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Ingresá un nombre para la bóveda.");
      return;
    }
    if (threshold < 1 || threshold > members.length) {
      setError(`El quórum debe estar entre 1 y ${members.length}.`);
      return;
    }

    const allowList = allowListRaw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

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
      members: members.map((m) => ({
        alias: m.alias.trim() || "Miembro",
        key_hash: m.key_hash.trim().toLowerCase(),
        role: m.role || "signer",
      })),
      rules: {
        per_tx_limit_lovelace: perTxAda ? Math.round(Number(perTxAda) * 1_000_000) : null,
        period_limit_lovelace: periodAda ? Math.round(Number(periodAda) * 1_000_000) : null,
        period_ms: periodAda ? (preset.rules.period_ms ?? 7 * 24 * 60 * 60 * 1000) : null,
        cooldown_ms: cooldownMin ? Math.round(Number(cooldownMin) * 60_000) : null,
        fee_cap_lovelace: feeCapAda ? Math.round(Number(feeCapAda) * 1_000_000) : null,
        protocol_fee_bps: DEFAULT_PROTOCOL_FEE_BPS,
        allow_list: allowList,
      },
    };

    setSubmitting(true);
    try {
      const created = await onCreateVault(payload);
      onCreatedSuccess(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  const activeRulesList = [
    "protocol_fee_guard (0.50%, mín. 1.5 ADA, tope 5%)",
    perTxAda ? `lovelace_spending_limit (${Number(perTxAda).toLocaleString("en-US")} ADA/tx)` : null,
    periodAda ? `lovelace_spending_period_limit (${Number(periodAda).toLocaleString("en-US")} ADA)` : null,
    cooldownMin ? `spending_window (${cooldownMin} min cooldown)` : null,
    allowListRaw.trim() ? "full_recipient_allow_list (activa)" : null,
    feeCapAda ? `fee_cap (${feeCapAda} ADA max tx fee)` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <div className="kicker">Onboarding · Presets Corporativos en 1 Clic</div>
          <h1 className="page-title">Crear Bóveda On-Chain</h1>
          <p className="page-subtitle">
            Componé una Main Treasury M-de-N o una Operating Smart Account 1-de-1 blindada con reglas{" "}
            <code className="mono">withdraw-0</code> de ContractsLibrary y{" "}
            <code className="mono">protocol_fee_guard</code>.
          </p>
        </div>
      </div>

      {/* 3 Presets in 1 Click */}
      <div className="grid-3">
        {VAULT_PRESETS.map((item) => {
          const selected = preset.id === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`preset-card ${selected ? "selected" : ""}`}
              onClick={() => applyPreset(item)}
            >
              <div className="row-between" style={{ width: "100%" }}>
                <span className="pill cobalt">{item.kicker}</span>
                {selected && (
                  <span className="pill ok">
                    <IconCheck size={12} /> Seleccionado
                  </span>
                )}
              </div>
              <h3 style={{ fontSize: 16 }}>{item.name}</h3>
              <p className="card-desc">{item.tagline}</p>
              <div className="row-wrap" style={{ gap: 5, marginTop: "auto" }}>
                {item.activeScripts.slice(0, 4).map((sc) => (
                  <span key={sc} className="pill mono" style={{ fontSize: 10.5 }}>
                    {sc}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>

      {/* Asymmetric Form + Dark Inset On-Chain Preview */}
      <form className="grid-asym" onSubmit={handleSubmit}>
        <div className="card stack-md">
          <div>
            <h2 className="card-title">Configuración de Bóveda y Firmantes</h2>
            <p className="card-desc">
              Los parámetros quedan anclados en el NFT <code className="mono">WalletConfig</code>{" "}
              (Settings) y en el datum inicial del <code className="mono">Smart Wallet</code>.
            </p>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="vaultName">Nombre de la bóveda</label>
              <input
                id="vaultName"
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="vaultThreshold">
                Quórum de firmas (M de {members.length})
              </label>
              <input
                id="vaultThreshold"
                type="number"
                className="input tabular"
                min={1}
                max={members.length}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value) || 1)}
                required
              />
            </div>
          </div>

          {/* Members */}
          <div className="stack-sm">
            <div className="row-between">
              <label style={{ fontSize: 12, fontWeight: 600 }}>
                Firmantes / Operadores ({members.length})
              </label>
              <button type="button" className="btn btn-sm" onClick={addMember}>
                <IconPlus size={13} /> Agregar firmante
              </button>
            </div>

            {members.map((m, idx) => (
              <div
                key={idx}
                className="card-compact"
                style={{ padding: 12, display: "grid", gridTemplateColumns: "150px 1fr auto", gap: 8, alignItems: "center" }}
              >
                <input
                  className="input"
                  value={m.alias}
                  placeholder="Alias"
                  onChange={(e) => updateMember(idx, { alias: e.target.value })}
                />
                <input
                  className="input mono"
                  style={{ fontSize: 12 }}
                  value={m.key_hash}
                  placeholder="VerificationKeyHash (56 hex)"
                  onChange={(e) => updateMember(idx, { key_hash: e.target.value })}
                />
                <div className="row-wrap" style={{ gap: 4 }}>
                  {walletSession && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      title="Usar mi wallet conectada"
                      onClick={() => updateMember(idx, { key_hash: walletSession.paymentKeyHash })}
                    >
                      Mi key
                    </button>
                  )}
                  {members.length > 1 && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => removeMember(idx)}
                      aria-label="Quitar firmante"
                    >
                      <IconX size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Guardrails withdraw-0 */}
          <div className="stack-sm">
            <div className="row-wrap" style={{ gap: 6 }}>
              <IconShield size={15} style={{ color: "var(--primary)" }} />
              <strong style={{ fontSize: 13 }}>Guardrails On-Chain (reglas withdraw-0)</strong>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="perTxAda">Tope por transacción (ADA)</label>
                <input
                  id="perTxAda"
                  type="number"
                  min={0}
                  step="any"
                  className="input tabular"
                  placeholder="Sin límite"
                  value={perTxAda}
                  onChange={(e) => setPerTxAda(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="periodAda">Tope por período (ADA)</label>
                <input
                  id="periodAda"
                  type="number"
                  min={0}
                  step="any"
                  className="input tabular"
                  placeholder="Opcional"
                  value={periodAda}
                  onChange={(e) => setPeriodAda(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="cooldownMin">Cooldown entre pagos (minutos)</label>
                <input
                  id="cooldownMin"
                  type="number"
                  min={0}
                  className="input tabular"
                  placeholder="Ej. 60"
                  value={cooldownMin}
                  onChange={(e) => setCooldownMin(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="feeCapAda">Tope de fee de red (ADA)</label>
                <input
                  id="feeCapAda"
                  type="number"
                  min={0}
                  step="0.1"
                  className="input tabular"
                  value={feeCapAda}
                  onChange={(e) => setFeeCapAda(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="allowList">Lista blanca de destinatarios (opcional, 1 dirección por línea)</label>
              <textarea
                id="allowList"
                className="textarea mono"
                style={{ fontSize: 12 }}
                placeholder="addr_test1..."
                value={allowListRaw}
                onChange={(e) => setAllowListRaw(e.target.value)}
              />
            </div>
          </div>

          {error && <div className="note-box danger">{error}</div>}

          <div className="row-between">
            <span className="field-hint">
              Red destino: <strong>{config.network}</strong> · Registra metadata en{" "}
              <code className="mono">api-rust</code>.
            </span>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <IconVault size={15} />
              {submitting ? "Creando bóveda..." : "Desplegar y Registrar Bóveda"}
            </button>
          </div>
        </div>

        {/* Right: Dark Inset Spec Preview */}
        <div className="stack-md">
          <div className="code-panel">
            <div className="code-head">
              <span>on-chain/deployment-preview.json</span>
              <span>CIP-69 · Plutus V3</span>
            </div>
            <div className="code-body">
              <div className="code-kv">
                <span className="code-k">preset</span>
                <span className="code-v">{preset.id}</span>
                <span className="code-k">vault_kind</span>
                <span className="code-v">{preset.kind}</span>
                <span className="code-k">wallet_config</span>
                <span className="code-v">
                  {threshold}-of-{members.length} (settingsScript untyped)
                </span>
                <span className="code-k">protocol_fee</span>
                <span className="code-v">50 bps (0.50%) · min 1.5 ADA · cap 5%</span>
                <span className="code-k">anti_double_sat</span>
                <span className="code-v">InlineDatum(FeeTag &#123; wallet_policy, token &#125;)</span>
              </div>
            </div>
          </div>

          <div className="card stack-sm">
            <h3 className="card-title">Reglas registradas en WalletDatum.spenders</h3>
            <p className="card-desc">
              Cada gasto de esta bóveda evaluará todas estas reglas simultáneamente vía{" "}
              <code className="mono">withdraw-0</code>:
            </p>
            <div className="stack-sm" style={{ marginTop: 4 }}>
              {activeRulesList.map((rule) => (
                <div key={rule} className="rule-row pass" style={{ padding: "8px 12px" }}>
                  <span className="mono" style={{ fontSize: 12 }}>
                    {rule}
                  </span>
                  <span className="pill cobalt">ON-CHAIN</span>
                </div>
              ))}
            </div>
          </div>

          <div className="note-box">
            <strong>Por qué 2 niveles (Main Treasury + Smart Account):</strong> Smart Wallet
            siempre impone el quórum mínimo de <code className="mono">WalletConfig</code>. Para
            gastos operativos rápidos con 1 firma, creá una Smart Account 1-de-1 blindada con
            límites que solo el admin de la empresa puede modificar.
          </div>
        </div>
      </form>
    </div>
  );
}

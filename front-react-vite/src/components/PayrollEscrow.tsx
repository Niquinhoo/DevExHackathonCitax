import { useEffect, useState } from "react";
import { cardanoscanTxUrl } from "../config";
import type {
  CreateEscrowPayload,
  CreateStreamPayload,
  MilestoneEscrow,
  PayrollStream,
  Vault,
} from "../lib/api";
import {
  computeProtocolFee,
  computeVestedPreview,
  formatAdaCompact,
  formatDateTime,
  shortHash,
} from "../lib/citaxProtocol";
import type { ConnectedWalletSession } from "../lib/wallet";
import { IconCheck, IconExternal, IconPlus, IconShield, IconStream } from "./Icons";

interface PayrollEscrowProps {
  vault: Vault;
  streams: PayrollStream[];
  escrows: MilestoneEscrow[];
  walletSession: ConnectedWalletSession | null;
  onCreateStream: (payload: CreateStreamPayload) => Promise<void>;
  onClaimStream: (streamId: string) => Promise<void>;
  onCreateEscrow: (payload: CreateEscrowPayload) => Promise<void>;
  onSettleEscrow: (escrowId: string, action: "approved" | "refunded") => Promise<void>;
}

export function PayrollEscrow({
  vault,
  streams,
  escrows,
  walletSession,
  onCreateStream,
  onClaimStream,
  onCreateEscrow,
  onSettleEscrow,
}: PayrollEscrowProps) {
  const [subTab, setSubTab] = useState<"payroll" | "escrow">("payroll");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // New Payroll Form
  const [empAlias, setEmpAlias] = useState("Carol · Frontend Engineer");
  const [empAddr, setEmpAddr] = useState("addr_test1qzcarolpayroll00112233445566778899");
  const [empAda, setEmpAda] = useState("1500");
  const [durationDays, setDurationDays] = useState("30");

  // New Escrow Form
  const [escTitle, setEscTitle] = useState("Hito 2 · Deploy Preprod & Verificación E2E");
  const [escPayeeAlias, setEscPayeeAlias] = useState("Dev Contractor");
  const [escPayeeAddr, setEscPayeeAddr] = useState("addr_test1qzcontractor9988776655443322");
  const [escAda, setEscAda] = useState("900");
  const [escDeadlineDays, setEscDeadlineDays] = useState("14");
  const [escHash, setEscHash] = useState(
    "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  );

  // Live 1s ticker so employee vested balance updates continuously
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const vaultStreams = streams.filter((s) => s.vault_id === vault.id);
  const vaultEscrows = escrows.filter((e) => e.vault_id === vault.id);

  async function handleNewStream(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const total = Math.round(Number(empAda) * 1_000_000);
    const days = Math.max(1, Number(durationDays) || 30);
    if (!total || total <= 0) return;

    const start = Date.now();
    const end = start + days * 24 * 60 * 60 * 1000;
    const recovery = end + 30 * 24 * 60 * 60 * 1000;

    setBusyId("new-stream");
    try {
      await onCreateStream({
        vault_id: vault.id,
        beneficiary_alias: empAlias.trim(),
        beneficiary_address: empAddr.trim(),
        beneficiary_key_hash: "3344556677889900aabbccddeeff00112233445566778899aabbccdd",
        locker_key_hash: walletSession?.paymentKeyHash ?? vault.admin_key_hash,
        total_lovelace: total,
        start_time_ms: start,
        end_time_ms: end,
        recovery_time_ms: recovery,
        tx_hash: `${Date.now().toString(16).padStart(64, "c").slice(0, 64)}`,
        output_index: 0,
      });
      setNotice({ ok: true, msg: `Stream de Vesting creado para ${empAlias}.` });
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function handleNewEscrow(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    const amount = Math.round(Number(escAda) * 1_000_000);
    const days = Math.max(1, Number(escDeadlineDays) || 14);
    if (!amount || amount <= 0) return;

    setBusyId("new-escrow");
    try {
      await onCreateEscrow({
        vault_id: vault.id,
        title: escTitle.trim(),
        milestone_hash: escHash.trim(),
        payer: walletSession?.paymentKeyHash ?? vault.admin_key_hash,
        payee_alias: escPayeeAlias.trim(),
        payee_address: escPayeeAddr.trim(),
        arbiter: vault.members[vault.members.length - 1]?.key_hash ?? vault.admin_key_hash,
        amount_lovelace: amount,
        deadline_ms: Date.now() + days * 24 * 60 * 60 * 1000,
        tx_hash: `${Date.now().toString(16).padStart(64, "d").slice(0, 64)}`,
        output_index: 0,
      });
      setNotice({ ok: true, msg: `Milestone Escrow "${escTitle}" bloqueado.` });
    } catch (err) {
      setNotice({ ok: false, msg: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div>
          <div className="kicker">
            <IconStream size={13} /> Superpoder eUTxO · Composición Atómica
          </div>
          <h1 className="page-title">Nómina Lineal & Escrows por Hitos</h1>
          <p className="page-subtitle">
            Streams continuos con <code className="mono">ContractsLibrary Vesting</code> y pagos por
            entregables con nuestro validador propio <code className="mono">milestone_escrow</code>{" "}
            (con escape hatch de reembolso libre de pausa).
          </p>
        </div>

        <div className="nav-tabs" role="tablist">
          <button
            type="button"
            className={`nav-tab ${subTab === "payroll" ? "active" : ""}`}
            onClick={() => setSubTab("payroll")}
          >
            Nómina Vesting <span className="nav-tab-badge">{vaultStreams.length}</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${subTab === "escrow" ? "active" : ""}`}
            onClick={() => setSubTab("escrow")}
          >
            Milestone Escrow <span className="nav-tab-badge">{vaultEscrows.length}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className={`note-box ${notice.ok ? "ok" : "danger"}`}>{notice.msg}</div>
      )}

      {subTab === "payroll" ? (
        <div className="grid-asym">
          {/* Left: Live Vesting Streams */}
          <div className="stack-md">
            {vaultStreams.length === 0 ? (
              <div className="card" style={{ textAlign: "center", padding: 32 }}>
                <h3 className="card-title">Sin streams de nómina activos</h3>
                <p className="card-desc">Creá un sueldo lineal desde el panel derecho.</p>
              </div>
            ) : (
              vaultStreams.map((s) => {
                const preview = computeVestedPreview(s, nowMs);
                return (
                  <article key={s.id} className="card stack-sm">
                    <div className="row-between">
                      <div className="row-wrap" style={{ gap: 8 }}>
                        <strong>{s.beneficiary_alias}</strong>
                        <span className={`pill ${s.status === "active" ? "cobalt" : "ok"}`}>
                          {s.status === "active" ? "En curso" : s.status}
                        </span>
                      </div>
                      <a
                        className="field-hint mono"
                        href={cardanoscanTxUrl(s.tx_hash)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {shortHash(s.tx_hash, 10, 6)} <IconExternal size={11} />
                      </a>
                    </div>

                    <div className="grid-3" style={{ gap: 10 }}>
                      <div>
                        <div className="field-hint">Total del contrato</div>
                        <strong className="tabular">{formatAdaCompact(s.total_lovelace)}</strong>
                      </div>
                      <div>
                        <div className="field-hint">Devengado hoy (claimable)</div>
                        <strong className="tabular" style={{ color: "var(--primary)" }}>
                          {formatAdaCompact(preview.vestedLovelace)}
                        </strong>
                      </div>
                      <div>
                        <div className="field-hint">Restante bloqueado</div>
                        <strong className="tabular">
                          {formatAdaCompact(preview.remainingLovelace)}
                        </strong>
                      </div>
                    </div>

                    <div className="stack-sm" style={{ gap: 5 }}>
                      <div className="row-between" style={{ fontSize: 12 }}>
                        <span className="muted">
                          {formatDateTime(s.start_time_ms)} → {formatDateTime(s.end_time_ms)}
                        </span>
                        <strong className="tabular">{preview.progressPct.toFixed(2)}%</strong>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{ width: `${preview.progressPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="row-between" style={{ paddingTop: 8, borderTop: "1px solid var(--border)" }}>
                      <span className="field-hint mono">
                        {shortHash(s.beneficiary_address, 18, 8)}
                      </span>
                      {s.status === "active" && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === s.id || preview.vestedLovelace <= 0n}
                          onClick={async () => {
                            setBusyId(s.id);
                            try {
                              await onClaimStream(s.id);
                              setNotice({
                                ok: true,
                                msg: `Claim ejecutado para ${s.beneficiary_alias} (${formatAdaCompact(preview.vestedLovelace)}).`,
                              });
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          <IconCheck size={13} />
                          Retirar sueldo (claim)
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Right: Create New Stream */}
          <form className="card stack-md" onSubmit={handleNewStream}>
            <div>
              <h3 className="card-title">Lanzar Stream de Nómina (Vesting)</h3>
              <p className="card-desc">
                Bloquea fondos linealmente desde <strong>{vault.name}</strong> en una sola tx
                atómica (<code className="mono">buildFundPayrollFromVaultTx</code>).
              </p>
            </div>

            <div className="field">
              <label htmlFor="empAlias">Colaborador / Beneficiario</label>
              <input
                id="empAlias"
                className="input"
                value={empAlias}
                onChange={(e) => setEmpAlias(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="empAddr">Dirección Cardano (preprod)</label>
              <input
                id="empAddr"
                className="input mono"
                style={{ fontSize: 12 }}
                value={empAddr}
                onChange={(e) => setEmpAddr(e.target.value)}
                required
              />
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="empAda">Total a liberar (ADA)</label>
                <input
                  id="empAda"
                  type="number"
                  min={5}
                  className="input tabular"
                  value={empAda}
                  onChange={(e) => setEmpAda(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="empDays">Duración (días)</label>
                <input
                  id="empDays"
                  type="number"
                  min={1}
                  className="input tabular"
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={busyId === "new-stream"}
            >
              <IconPlus size={14} />
              {busyId === "new-stream" ? "Creando..." : "Crear Stream de Nómina"}
            </button>
          </form>
        </div>
      ) : (
        <div className="grid-asym">
          {/* Left: Escrows List */}
          <div className="stack-md">
            {vaultEscrows.length === 0 ? (
              <div className="card" style={{ textAlign: "center", padding: 32 }}>
                <h3 className="card-title">Sin hitos en escrow</h3>
                <p className="card-desc">Creá un hito auditable desde el panel derecho.</p>
              </div>
            ) : (
              vaultEscrows.map((e) => {
                const fee = computeProtocolFee(BigInt(e.amount_lovelace));
                const payout = BigInt(e.amount_lovelace) - fee;
                const canRefund = nowMs >= e.deadline_ms;
                return (
                  <article key={e.id} className="card stack-sm">
                    <div className="row-between">
                      <div className="row-wrap" style={{ gap: 8 }}>
                        <strong>{e.title}</strong>
                        <span
                          className={`pill ${
                            e.status === "locked"
                              ? "cobalt"
                              : e.status === "approved"
                                ? "ok"
                                : ""
                          }`}
                        >
                          {e.status}
                        </span>
                      </div>
                      <span className="field-hint tabular">
                        Deadline: {formatDateTime(e.deadline_ms)}
                      </span>
                    </div>

                    <div className="grid-3" style={{ gap: 10 }}>
                      <div>
                        <div className="field-hint">Contratista (Payee)</div>
                        <strong>{e.payee_alias}</strong>
                      </div>
                      <div>
                        <div className="field-hint">Pago neto al aprobar</div>
                        <strong className="tabular">{formatAdaCompact(payout)}</strong>
                      </div>
                      <div>
                        <div className="field-hint">Fee (EscrowPayoutTag)</div>
                        <strong className="tabular">{formatAdaCompact(fee)}</strong>
                      </div>
                    </div>

                    <div className="code-panel">
                      <div className="code-body" style={{ padding: "9px 12px" }}>
                        <div className="code-kv" style={{ gridTemplateColumns: "110px 1fr" }}>
                          <span className="code-k">milestone_hash</span>
                          <span className="code-v">{shortHash(e.milestone_hash, 20, 10)}</span>
                          <span className="code-k">auth_model</span>
                          <span className="code-v">
                            Credential (payer OR arbiter) · Refund libre de pause_protocol
                          </span>
                        </div>
                      </div>
                    </div>

                    {e.status === "locked" && (
                      <div className="row-between" style={{ paddingTop: 6 }}>
                        <span className="field-hint">
                          {canRefund
                            ? "Deadline cumplido: escape hatch Refund habilitado."
                            : "Refund bloqueado por lower_bound < deadline."}
                        </span>
                        <div className="row-wrap" style={{ gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={!canRefund || busyId === e.id}
                            onClick={() => onSettleEscrow(e.id, "refunded")}
                          >
                            Reembolsar (Refund)
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busyId === e.id}
                            onClick={async () => {
                              setBusyId(e.id);
                              try {
                                await onSettleEscrow(e.id, "approved");
                                setNotice({
                                  ok: true,
                                  msg: `Hito "${e.title}" aprobado y pagado al contratista.`,
                                });
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            <IconCheck size={13} />
                            Aprobar Hito (Approve)
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>

          {/* Right: Create Escrow */}
          <form className="card stack-md" onSubmit={handleNewEscrow}>
            <div>
              <div className="kicker">
                <IconShield size={12} /> Validador propio · milestone_escrow.ak
              </div>
              <h3 className="card-title">Fondear Hito en Escrow</h3>
              <p className="card-desc">
                El contratista cobra solo cuando <code className="mono">payer</code> o{" "}
                <code className="mono">arbiter</code> aprueba; tras <code className="mono">deadline</code>,
                el pagador puede recuperar fondos incluso si el protocolo está pausado.
              </p>
            </div>

            <div className="field">
              <label htmlFor="escTitle">Título del entregable</label>
              <input
                id="escTitle"
                className="input"
                value={escTitle}
                onChange={(e) => setEscTitle(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="escPayeeAlias">Contratista</label>
              <input
                id="escPayeeAlias"
                className="input"
                value={escPayeeAlias}
                onChange={(e) => setEscPayeeAlias(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="escPayeeAddr">Dirección contratista (preprod)</label>
              <input
                id="escPayeeAddr"
                className="input mono"
                style={{ fontSize: 12 }}
                value={escPayeeAddr}
                onChange={(e) => setEscPayeeAddr(e.target.value)}
                required
              />
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="escAda">Monto (ADA)</label>
                <input
                  id="escAda"
                  type="number"
                  min={5}
                  className="input tabular"
                  value={escAda}
                  onChange={(e) => setEscAda(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="escDeadline">Deadline (días)</label>
                <input
                  id="escDeadline"
                  type="number"
                  min={1}
                  className="input tabular"
                  value={escDeadlineDays}
                  onChange={(e) => setEscDeadlineDays(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="escHash">SHA-256 / Blake2b del entregable (milestone_hash)</label>
              <input
                id="escHash"
                className="input mono"
                style={{ fontSize: 11.5 }}
                value={escHash}
                onChange={(e) => setEscHash(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={busyId === "new-escrow"}
            >
              <IconPlus size={14} />
              {busyId === "new-escrow" ? "Bloqueando..." : "Bloquear Hito en Escrow"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

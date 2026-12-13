import { useEffect, useState } from "react";
import { cardanoscanTxUrl } from "../config";
import type {
  CreateProposalPayload,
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
  shortHash, statusLabel } from "../lib/citaxProtocol";
import { buildTreasuryAccountingCsv, downloadCsv } from "../lib/exportCsv";
import {
  errorMessage,
  getVaultDeployment,
  liveBatchFundPayroll,
  liveBlocker,
  liveClaimPayroll,
  liveFundEscrow,
  liveFundPayroll,
  liveMode,
  liveSettleEscrow,
  paymentKeyHash,
} from "../lib/citax";
import type { ConnectedWalletSession } from "../lib/wallet";
import { tr, useLang } from "../lib/i18n";
import { IconCheck, IconChevronDown, IconDownload, IconExternal, IconPlus, IconX } from "./Icons";

interface PayrollEscrowProps {
  vault: Vault;
  streams: PayrollStream[];
  escrows: MilestoneEscrow[];
  walletSession: ConnectedWalletSession | null;
  onCreateStream: (payload: CreateStreamPayload) => Promise<void>;
  onClaimStream: (streamId: string) => Promise<void>;
  onCreateEscrow: (payload: CreateEscrowPayload) => Promise<void>;
  onSettleEscrow: (escrowId: string, action: "approved" | "refunded", txHash?: string) => Promise<void>;
  onCreateProposal: (vaultId: string, payload: CreateProposalPayload) => Promise<void>;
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
  onCreateProposal,
}: PayrollEscrowProps) {
  const lang = useLang();
  const deployment = getVaultDeployment(vault.id);
  // Live only for vaults deployed from this browser: their streams and escrows exist on chain.
  const liveSession = walletSession && deployment && !liveBlocker(walletSession) ? walletSession : null;
  const mode = liveMode(walletSession, vault.id);
  const [subTab, setSubTab] = useState<"payroll" | "batch" | "escrow">("payroll");
  const [showCreateSheet, setShowCreateSheet] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  // Batch Multi-Recipient Payroll (N employees, 1 signature round)
  const [batchDays, setBatchDays] = useState("30");
  const [batchRows, setBatchRows] = useState<
    Array<{ id: string; alias: string; address: string; ada: string }>
  >([
    { id: "b1", alias: "Alice · Aiken", address: "addr_test1qzalicepayroll001122334455667788", ada: "60" },
    { id: "b2", alias: "Bob · Backend", address: "addr_test1qzbobpayroll998877665544332211", ada: "50" },
    { id: "b3", alias: "Carol · Frontend", address: "addr_test1qzcarolpayroll1122334455667788", ada: "40" },
  ]);

  // New Payroll
  const [empAlias, setEmpAlias] = useState("Carol · Frontend");
  const [empAddr, setEmpAddr] = useState("addr_test1qzcarolpayroll00112233445566778899");
  const [empAda, setEmpAda] = useState("120");
  const [durationDays, setDurationDays] = useState("30");

  // New Escrow
  const [escTitle, setEscTitle] = useState(lang === "en" ? "Milestone 2 · Preprod deploy" : "Hito 2 · Deploy Preprod");
  const [escPayeeAlias, setEscPayeeAlias] = useState("Dev Contractor");
  const [escPayeeAddr, setEscPayeeAddr] = useState("addr_test1qzcontractor9988776655443322");
  const [escAda, setEscAda] = useState("80");
  const [escDeadlineDays, setEscDeadlineDays] = useState("14");
  const [escHash, setEscHash] = useState(
    "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  );

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  async function settle(e: MilestoneEscrow, action: "approved" | "refunded") {
    if (!walletSession) {
      setNotice({
        ok: false,
        msg: tr(
          lang,
          "Conectá una wallet CIP-30 (Lace / Eternl) en Preprod para firmar on-chain.",
          "Connect a Preprod CIP-30 wallet (Lace / Eternl) to sign and submit on-chain.",
        ),
      });
      return;
    }
    const hash = liveSession ? await liveSettleEscrow(liveSession, e, action) : undefined;
    await onSettleEscrow(e.id, action, hash);
  }

  const vaultStreams = streams.filter((s) => s.vault_id === vault.id);
  const vaultEscrows = escrows.filter((e) => e.vault_id === vault.id);

  function handleExportCsv() {
    const csv = buildTreasuryAccountingCsv(vault, [], vaultStreams, vaultEscrows);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(`citax-pagos-${vault.id}-${stamp}.csv`, csv);
  }

  async function handleNewStream(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (!walletSession) {
      setNotice({
        ok: false,
        msg: tr(
          lang,
          "Conectá una wallet CIP-30 (Lace / Eternl) en Preprod para firmar on-chain.",
          "Connect a Preprod CIP-30 wallet (Lace / Eternl) to sign and submit on-chain.",
        ),
      });
      return;
    }
    const total = Math.round(Number(empAda) * 1_000_000);
    const days = Math.max(1, Number(durationDays) || 30);
    if (!total || total <= 0) return;

    const start = Date.now();
    const end = start + days * 24 * 60 * 60 * 1000;
    const recovery = end + 30 * 24 * 60 * 60 * 1000;

    setBusyId("new-stream");
    try {
      // Live: the vault funds the Vesting stream atomically (spec §5.5); members co-sign in Firmas.
      const live =
        liveSession && deployment
          ? await liveFundPayroll(liveSession, deployment, {
              beneficiaryAddress: empAddr.trim(),
              lovelace: BigInt(total),
              startTime: start,
              endTime: end,
              recoveryTime: recovery,
            })
          : null;
      if (live) {
        await onCreateProposal(vault.id, {
          kind: "payroll",
          description: `${tr(lang, "Nómina", "Payroll")} ${empAlias.trim()} (${days} ${tr(lang, "días", "days")})`,
          recipient: empAddr.trim(),
          amount_lovelace: total,
          fee_lovelace: Number(live.fee),
          tx_cbor: live.txCbor,
          signer_key_hash: liveSession!.paymentKeyHash,
          created_by: liveSession!.name,
        });
      }
      await onCreateStream({
        vault_id: vault.id,
        beneficiary_alias: empAlias.trim(),
        beneficiary_address: empAddr.trim(),
        beneficiary_key_hash: live
          ? paymentKeyHash(empAddr.trim())
          : "3344556677889900aabbccddeeff00112233445566778899aabbccdd",
        locker_key_hash: walletSession?.paymentKeyHash ?? vault.admin_key_hash,
        total_lovelace: total,
        start_time_ms: start,
        end_time_ms: end,
        recovery_time_ms: recovery,
        tx_hash: live?.txHash ?? `${Date.now().toString(16).padStart(64, "c").slice(0, 64)}`,
        output_index: 0,
      });
      setShowCreateSheet(false);
      setNotice({
        ok: true,
        msg: live
          ? tr(
              lang,
              `Nómina de ${empAlias} propuesta: faltan firmas en Firmas para enviarla.`,
              `Payroll for ${empAlias} proposed: collect signatures in Signatures to submit it.`,
            )
          : tr(lang, `Nómina creada para ${empAlias}.`, `Payroll created for ${empAlias}.`),
      });
    } catch (err) {
      setNotice({ ok: false, msg: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function handleNewEscrow(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (!walletSession) {
      setNotice({
        ok: false,
        msg: tr(
          lang,
          "Conectá una wallet CIP-30 (Lace / Eternl) en Preprod para firmar on-chain.",
          "Connect a Preprod CIP-30 wallet (Lace / Eternl) to sign and submit on-chain.",
        ),
      });
      return;
    }
    const amount = Math.round(Number(escAda) * 1_000_000);
    const days = Math.max(1, Number(escDeadlineDays) || 14);
    if (!amount || amount <= 0) return;

    setBusyId("new-escrow");
    try {
      const arbiter = vault.members[vault.members.length - 1]?.key_hash ?? vault.admin_key_hash;
      const deadline = Date.now() + days * 24 * 60 * 60 * 1000;
      // Live: the vault locks the milestone escrow atomically (spec §5.7).
      const live =
        liveSession && deployment
          ? await liveFundEscrow(liveSession, deployment, {
              payeeAddress: escPayeeAddr.trim(),
              arbiterKeyHash: arbiter,
              lovelace: BigInt(amount),
              deadline,
              milestoneHash: escHash.trim(),
            })
          : null;
      if (live) {
        await onCreateProposal(vault.id, {
          kind: "escrow",
          description: `Escrow: ${escTitle.trim()}`,
          recipient: escPayeeAddr.trim(),
          amount_lovelace: amount,
          fee_lovelace: Number(live.fee),
          tx_cbor: live.txCbor,
          signer_key_hash: liveSession!.paymentKeyHash,
          created_by: liveSession!.name,
        });
      }
      await onCreateEscrow({
        vault_id: vault.id,
        title: escTitle.trim(),
        milestone_hash: escHash.trim(),
        payer: live ? deployment!.adminKeyHash : walletSession?.paymentKeyHash ?? vault.admin_key_hash,
        payee_alias: escPayeeAlias.trim(),
        payee_address: escPayeeAddr.trim(),
        arbiter,
        amount_lovelace: amount,
        deadline_ms: deadline,
        tx_hash: live?.txHash ?? `${Date.now().toString(16).padStart(64, "d").slice(0, 64)}`,
        output_index: 0,
      });
      setShowCreateSheet(false);
      setNotice({ ok: true, msg: tr(lang, `Hito "${escTitle}" bloqueado en escrow.`, `Milestone "${escTitle}" locked in escrow.`) });
    } catch (err) {
      setNotice({ ok: false, msg: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  const batchTotalLovelace = batchRows.reduce(
    (sum, r) => sum + Math.max(0, Math.round((Number(r.ada) || 0) * 1_000_000)),
    0,
  );
  const batchFeeLovelace =
    batchTotalLovelace > 0
      ? Number(computeProtocolFee(BigInt(batchTotalLovelace), vault.rules.protocol_fee_bps ?? 50))
      : 0;

  async function handleBatchPayroll(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (!walletSession) {
      setNotice({
        ok: false,
        msg: tr(
          lang,
          "Conectá una wallet CIP-30 (Lace / Eternl) en Preprod para firmar el lote on-chain.",
          "Connect a Preprod CIP-30 wallet (Lace / Eternl) to sign the batch on-chain.",
        ),
      });
      return;
    }
    const valid = batchRows
      .map((r) => ({
        alias: r.alias.trim() || tr(lang, "Colaborador", "Employee"),
        address: r.address.trim(),
        lovelace: Math.round((Number(r.ada) || 0) * 1_000_000),
      }))
      .filter((r) => r.address.length > 0 && r.lovelace > 0);
    if (valid.length === 0) {
      setNotice({ ok: false, msg: tr(lang, "Agregá al menos 1 destinatario con dirección y monto > 0.", "Add at least 1 recipient with an address and amount > 0.") });
      return;
    }
    if (valid.length > 25) {
      setNotice({ ok: false, msg: tr(lang, "Máximo 25 destinatarios por transacción atómica.", "Maximum 25 recipients per atomic transaction.") });
      return;
    }

    const days = Math.max(1, Number(batchDays) || 30);
    const start = Date.now();
    const end = start + days * 24 * 60 * 60 * 1000;
    const recovery = end + 30 * 24 * 60 * 60 * 1000;
    const totalLovelace = valid.reduce((s, r) => s + r.lovelace, 0);

    setBusyId("batch-payroll");
    try {
      const live =
        liveSession && deployment
          ? await liveBatchFundPayroll(
              liveSession,
              deployment,
              valid.map((r) => ({
                beneficiaryAddress: r.address,
                lovelace: BigInt(r.lovelace),
                startTime: start,
                endTime: end,
                recoveryTime: recovery,
              })),
            )
          : null;

      const feeLov = live ? Number(live.fee) : batchFeeLovelace;
      const demoCbor = `84a400${Date.now().toString(16)}`;
      await onCreateProposal(vault.id, {
        kind: "payroll",
        description: tr(
          lang,
          `Nómina batch · ${valid.length} empleados (${days} días, 1 sola firma)`,
          `Batch payroll · ${valid.length} employees (${days} days, 1 signature)`,
        ),
        recipient: `batch:${valid.length}`,
        amount_lovelace: totalLovelace,
        fee_lovelace: feeLov,
        recipients: valid.map((r) => ({
          address: r.address,
          alias: r.alias,
          amount_lovelace: r.lovelace,
          kind: "payroll",
        })),
        tx_cbor: live?.txCbor ?? demoCbor,
        signer_key_hash: liveSession?.paymentKeyHash ?? vault.members[0]?.key_hash,
        created_by: liveSession?.name ?? vault.members[0]?.alias ?? "Admin",
      });

      const txHash = live?.txHash ?? `${Date.now().toString(16).padStart(64, "e").slice(0, 64)}`;
      for (let i = 0; i < valid.length; i++) {
        const r = valid[i]!;
        await onCreateStream({
          vault_id: vault.id,
          beneficiary_alias: r.alias,
          beneficiary_address: r.address,
          beneficiary_key_hash: live
            ? paymentKeyHash(r.address)
            : `${(i + 1).toString(16).padStart(56, "a")}`,
          locker_key_hash: walletSession?.paymentKeyHash ?? vault.admin_key_hash,
          total_lovelace: r.lovelace,
          start_time_ms: start,
          end_time_ms: end,
          recovery_time_ms: recovery,
          tx_hash: txHash,
          output_index: i,
        });
      }

      setNotice({
        ok: true,
        msg: tr(
          lang,
          `Lote atómico de ${valid.length} empleados (${formatAdaCompact(totalLovelace)}) propuesto en 1 sola firma. Revisalo en Firmas.`,
          `Atomic batch of ${valid.length} employees (${formatAdaCompact(totalLovelace)}) proposed with 1 signature. Review it in Signatures.`,
        ),
      });
    } catch (err) {
      setNotice({ ok: false, msg: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack-md">
      <div className="view-header">
        <div>
          <h1 className="view-title">{tr(lang, "Pagos programados", "Scheduled Payments")}</h1>
          <span className="field-hint">{vault.name}</span>
        </div>

        <div className="row-wrap">
          {(vaultStreams.length > 0 || vaultEscrows.length > 0) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleExportCsv}
              title={tr(
                lang,
                "Exportar nóminas y escrows a CSV contable",
                "Export payroll streams & escrows to accounting CSV",
              )}
            >
              <IconDownload size={13} />
              {tr(lang, "Exportar CSV", "Export CSV")}
            </button>
          )}
          {subTab !== "batch" && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowCreateSheet(true)}
            >
              <IconPlus size={14} />
              {subTab === "payroll"
                ? tr(lang, "Nueva nómina", "New Payroll")
                : tr(lang, "Nuevo hito", "New Milestone")}
            </button>
          )}
        </div>
      </div>

      <div className="row-wrap" style={{ gap: 6 }}>
        <button
          type="button"
          className={`btn btn-sm ${subTab === "payroll" ? "btn-ink" : ""}`}
          onClick={() => setSubTab("payroll")}
        >
          {tr(lang, "Nómina", "Payroll")} ({vaultStreams.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm ${subTab === "batch" ? "btn-ink" : ""}`}
          onClick={() => setSubTab("batch")}
        >
          {tr(lang, "Lote (1 firma)", "Batch (1 sig)")}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${subTab === "escrow" ? "btn-ink" : ""}`}
          onClick={() => setSubTab("escrow")}
        >
          {tr(lang, "Hitos Escrow", "Milestone Escrows")} ({vaultEscrows.length})
        </button>
      </div>

      {notice && <div className={`note-box ${notice.ok ? "ok" : "danger"}`}>{notice.msg}</div>}

      {subTab === "batch" ? (
        <form className="card stack-md" onSubmit={(e) => void handleBatchPayroll(e)}>
          <div className="row-between">
            <div>
              <strong style={{ display: "block", fontSize: 15 }}>
                {tr(lang, "Nómina Batch Atómica (eUTxO)", "Atomic Batch Payroll (eUTxO)")}
              </strong>
              <span className="field-hint">
                {tr(
                  lang,
                  `Configurá hasta 25 empleados y aprobá el total con 1 sola ronda de firmas ${vault.threshold}-de-${vault.members.length}.`,
                  `Configure up to 25 recipients and approve all streams in 1 single ${vault.threshold}-of-${vault.members.length} signature round.`,
                )}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={batchRows.length >= 25}
              onClick={() =>
                setBatchRows((prev) => [
                  ...prev,
                  {
                    id: `b-${Date.now()}`,
                    alias: `${tr(lang, "Empleado", "Recipient")} ${prev.length + 1}`,
                    address: "",
                    ada: "50",
                  },
                ])
              }
            >
              <IconPlus size={13} /> {tr(lang, "Agregar", "Add")}
            </button>
          </div>

          <div className="stack-sm">
            {batchRows.map((row, idx) => (
              <div
                key={row.id}
                style={{
                  padding: "10px 12px",
                  borderRadius: 12,
                  background: "var(--surface-soft, #f3f7fc)",
                  display: "grid",
                  gap: 8,
                }}
              >
                <div className="row-wrap" style={{ gap: 8 }}>
                  <input
                    className="input"
                    style={{ flex: "1 1 160px", minWidth: 0 }}
                    placeholder={`Alias #${idx + 1}`}
                    value={row.alias}
                    onChange={(e) =>
                      setBatchRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, alias: e.target.value } : r)),
                      )
                    }
                  />
                  <input
                    type="number"
                    min={2}
                    step="any"
                    className="input tabular"
                    style={{ flex: "0 0 110px" }}
                    placeholder="ADA"
                    value={row.ada}
                    onChange={(e) =>
                      setBatchRows((prev) =>
                        prev.map((r) => (r.id === row.id ? { ...r, ada: e.target.value } : r)),
                      )
                    }
                    required
                  />
                  {batchRows.length > 1 && (
                    <button
                      type="button"
                      className="icon-circle-btn"
                      aria-label={tr(lang, "Quitar destinatario", "Remove recipient")}
                      onClick={() => setBatchRows((prev) => prev.filter((r) => r.id !== row.id))}
                    >
                      <IconX size={13} />
                    </button>
                  )}
                </div>
                <input
                  className="input mono"
                  style={{ fontSize: 11.5 }}
                  placeholder="addr_test1..."
                  value={row.address}
                  onChange={(e) =>
                    setBatchRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, address: e.target.value } : r)),
                    )
                  }
                  required
                />
              </div>
            ))}
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="batchDays">
                {tr(lang, "Duración vesting (días)", "Vesting duration (days)")}
              </label>
              <input
                id="batchDays"
                type="number"
                min={1}
                className="input tabular"
                value={batchDays}
                onChange={(e) => setBatchDays(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>{tr(lang, "Resumen del lote", "Batch summary")}</label>
              <div className="note-box ok" style={{ margin: 0, padding: "8px 10px", fontSize: 12.5 }}>
                <strong>
                  {batchRows.length} {tr(lang, "empleados", "recipients")}
                </strong>{" "}
                · Total <strong>{formatAdaCompact(batchTotalLovelace)}</strong> ·{" "}
                {tr(lang, "1 solo fee", "1 single fee")}{" "}
                <strong>{formatAdaCompact(batchFeeLovelace)}</strong>
              </div>
            </div>
          </div>

          <p className={`mode-line${mode.live ? " live" : ""}`}>
            {mode.live
              ? mode.text
              : tr(
                  lang,
                  "Modo demo: Conectá una wallet CIP-30 para firmar.",
                  "Read-only preview: Connect a Preprod CIP-30 wallet to sign.",
                )}
          </p>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!walletSession || busyId === "batch-payroll" || batchTotalLovelace <= 0}
          >
            {busyId === "batch-payroll"
              ? tr(lang, "Armando transacción atómica…", "Building atomic transaction…")
              : !walletSession
                ? tr(lang, "Conectá wallet para proponer lote", "Connect wallet to propose batch")
                : tr(
                    lang,
                    `Proponer lote (${batchRows.length} pagos en 1 firma)`,
                    `Propose batch (${batchRows.length} payouts in 1 sig)`,
                  )}
          </button>
        </form>
      ) : subTab === "payroll" ? (
        <div className="stack-sm">
          {vaultStreams.length === 0 ? (
            <div className="card" style={{ textAlign: "center", padding: 32 }}>
              <strong style={{ display: "block", marginBottom: 4 }}>
                {tr(lang, "Sin sueldos activos", "No active payroll streams")}
              </strong>
              <span className="field-hint">
                {tr(
                  lang,
                  "Creá un pago lineal con el botón “Nueva nómina”.",
                  "Create a linear stream with the “New Payroll” button.",
                )}
              </span>
            </div>
          ) : (
            vaultStreams.map((s) => {
              const preview = computeVestedPreview(s, nowMs);
              return (
                <article key={s.id} className="card stack-sm">
                  <div className="row-between">
                    <div>
                      <strong style={{ fontSize: 15, display: "block" }}>
                        {s.beneficiary_alias}
                      </strong>
                      <span className="field-hint">
                        Total {formatAdaCompact(s.total_lovelace)} · {tr(lang, "vence", "ends")}{" "}
                        {formatDateTime(s.end_time_ms)}
                      </span>
                    </div>
                    <div className="row-right">
                      <strong className="tabular" style={{ fontSize: 16, color: "var(--primary)" }}>
                        {formatAdaCompact(preview.vestedLovelace)}
                      </strong>
                      <span className="field-hint">
                        {tr(lang, "disponible hoy", "claimable now")}
                      </span>
                    </div>
                  </div>

                  <div className="stack-xs">
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${preview.progressPct}%` }}
                      />
                    </div>
                    <div className="row-between" style={{ fontSize: 12 }}>
                      <span className="field-hint tabular">
                        {preview.progressPct.toFixed(1)}% {tr(lang, "liberado", "vested")}
                      </span>
                      <span className="pill">{statusLabel(s.status)}</span>
                    </div>
                  </div>

                  <div className="row-between" style={{ paddingTop: 4 }}>
                    <a
                      className="field-hint mono"
                      href={cardanoscanTxUrl(s.tx_hash)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {shortHash(s.tx_hash, 10, 6)} <IconExternal size={11} />
                    </a>

                    {s.status === "active" && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!walletSession || busyId === s.id || preview.vestedLovelace <= 0n}
                        title={
                          !walletSession
                            ? tr(
                                lang,
                                "Conectá la wallet CIP-30 del beneficiario en Preprod para retirar",
                                "Connect the beneficiary Preprod CIP-30 wallet to claim on-chain",
                              )
                            : undefined
                        }
                        onClick={async () => {
                          if (!walletSession) return;
                          setBusyId(s.id);
                          try {
                            const claimer = walletSession && !liveBlocker(walletSession) ? walletSession : null;
                            if (claimer && claimer.paymentKeyHash !== s.beneficiary_key_hash.toLowerCase()) {
                              throw new Error(
                                tr(
                                  lang,
                                  `Conectá la wallet de ${s.beneficiary_alias} (beneficiario) para retirar.`,
                                  `Connect ${s.beneficiary_alias}'s wallet (beneficiary) to claim.`,
                                ),
                              );
                            }
                            const hash = claimer
                              ? await liveClaimPayroll(claimer, s.tx_hash, s.output_index)
                              : null;
                            await onClaimStream(s.id);
                            setNotice({
                              ok: true,
                              msg: hash
                                ? tr(
                                    lang,
                                    `Retiro enviado: ${shortHash(hash, 10, 6)}.`,
                                    `Claim submitted: ${shortHash(hash, 10, 6)}.`,
                                  )
                                : tr(
                                    lang,
                                    `Retiro completado para ${s.beneficiary_alias}.`,
                                    `Claim completed for ${s.beneficiary_alias}.`,
                                  ),
                            });
                          } catch (err) {
                            setNotice({ ok: false, msg: errorMessage(err) });
                          } finally {
                            setBusyId(null);
                          }
                        }}
                      >
                        <IconCheck size={13} />
                        {!walletSession
                          ? tr(lang, "Conectá wallet para retirar", "Connect wallet to claim")
                          : tr(lang, "Retirar sueldo", "Claim stream")}
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      ) : (
        <div className="stack-sm">
          {vaultEscrows.length === 0 ? (
            <div className="card" style={{ textAlign: "center", padding: 32 }}>
              <strong style={{ display: "block", marginBottom: 4 }}>
                {tr(lang, "Sin hitos en escrow", "No milestone escrows")}
              </strong>
              <span className="field-hint">
                {tr(
                  lang,
                  "Creá un pago por entregable con “Nuevo hito”.",
                  "Create a deliverable-gated payout with “New Milestone”.",
                )}
              </span>
            </div>
          ) : (
            vaultEscrows.map((e) => {
              const fee = computeProtocolFee(BigInt(e.amount_lovelace));
              const payout = BigInt(e.amount_lovelace) - fee;
              const canRefund = nowMs >= e.deadline_ms;

              return (
                <article key={e.id} className="card stack-sm">
                  <div className="row-between">
                    <div>
                      <strong style={{ fontSize: 15, display: "block" }}>{e.title}</strong>
                      <span className="field-hint">
                        {e.payee_alias} · {tr(lang, "vence", "deadline")}{" "}
                        {formatDateTime(e.deadline_ms)}
                      </span>
                    </div>
                    <div className="row-right">
                      <strong className="tabular" style={{ fontSize: 16 }}>
                        {formatAdaCompact(payout)}
                      </strong>
                      <span className={`pill ${e.status === "approved" ? "ok" : "cobalt"}`}>
                        {statusLabel(e.status)}
                      </span>
                    </div>
                  </div>

                  {e.status === "locked" && (
                    <div className="row-between" style={{ paddingTop: 4 }}>
                      <span className="field-hint">
                        Fee {formatAdaCompact(fee)}
                      </span>
                      <div className="row-wrap" style={{ gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          disabled={!walletSession || !canRefund || busyId === e.id}
                          title={
                            !walletSession
                              ? tr(
                                  lang,
                                  "Conectá una wallet CIP-30 en Preprod para reembolsar",
                                  "Connect a Preprod CIP-30 wallet to refund on-chain",
                                )
                              : canRefund
                                ? tr(
                                    lang,
                                    "Recuperar fondos tras deadline (libre de pausa)",
                                    "Recover funds after deadline (pause-immune)",
                                  )
                                : tr(
                                    lang,
                                    "Disponible al vencer el deadline",
                                    "Available after deadline expires",
                                  )
                          }
                          onClick={() =>
                            void settle(e, "refunded").catch((err: unknown) =>
                              setNotice({ ok: false, msg: errorMessage(err) })
                            )
                          }
                        >
                          {tr(lang, "Reembolsar", "Refund")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={!walletSession || busyId === e.id}
                          title={
                            !walletSession
                              ? tr(
                                  lang,
                                  "Conectá una wallet CIP-30 en Preprod para aprobar on-chain",
                                  "Connect a Preprod CIP-30 wallet to approve on-chain",
                                )
                              : undefined
                          }
                          onClick={async () => {
                            if (!walletSession) return;
                            setBusyId(e.id);
                            try {
                              await settle(e, "approved");
                              setNotice({
                                ok: true,
                                msg: tr(
                                  lang,
                                  `Hito "${e.title}" aprobado.`,
                                  `Milestone "${e.title}" approved.`,
                                ),
                              });
                            } catch (err) {
                              setNotice({ ok: false, msg: errorMessage(err) });
                            } finally {
                              setBusyId(null);
                            }
                          }}
                        >
                          <IconCheck size={13} />
                          {!walletSession
                            ? tr(lang, "Conectá wallet para aprobar", "Connect wallet to approve")
                            : tr(lang, "Aprobar pago", "Approve payout")}
                        </button>
                      </div>
                    </div>
                  )}

                  <details className="tech-details">
                    <summary>
                      <span>
                        {tr(
                          lang,
                          "Ver hash de entregable y contrato",
                          "View deliverable hash & contract",
                        )}
                      </span>
                      <IconChevronDown size={13} />
                    </summary>
                    <div className="tech-details-body">
                      <div className="code-panel">
                        <div className="code-body">
                          <div className="code-kv">
                            <span className="code-k">milestone_hash</span>
                            <span className="code-v">{shortHash(e.milestone_hash, 20, 10)}</span>
                            <span className="code-k">escape_hatch</span>
                            <span className="code-v">
                              {tr(lang, "Refund libre de pause_protocol tras deadline", "Refund exempt from pause_protocol after deadline")}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </details>
                </article>
              );
            })
          )}
        </div>
      )}

      {/* CREATE SHEET */}
      {showCreateSheet && (
        <div
          className="sheet-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateSheet(false);
          }}
        >
          {subTab === "payroll" ? (
            <form className="sheet-card" onSubmit={handleNewStream}>
              <div className="row-between">
                <h2>{tr(lang, "Nueva nómina (Vesting)", "New payroll (Vesting)")}</h2>
                <button
                  type="button"
                  className="icon-circle-btn"
                  onClick={() => setShowCreateSheet(false)}
                  aria-label={tr(lang, "Cerrar", "Close")}
                >
                  <IconX size={14} />
                </button>
              </div>
              <div className="field">
                <label htmlFor="sAlias">{tr(lang, "Beneficiario", "Beneficiary")}</label>
                <input
                  id="sAlias"
                  className="input"
                  value={empAlias}
                  onChange={(e) => setEmpAlias(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="sAddr">{tr(lang, "Dirección Cardano", "Cardano address")}</label>
                <input
                  id="sAddr"
                  className="input mono"
                  style={{ fontSize: 12 }}
                  value={empAddr}
                  onChange={(e) => setEmpAddr(e.target.value)}
                  required
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="sAda">Total (ADA)</label>
                  <input
                    id="sAda"
                    type="number"
                    min={5}
                    className="input tabular"
                    value={empAda}
                    onChange={(e) => setEmpAda(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="sDays">{tr(lang, "Duración (días)", "Duration (days)")}</label>
                  <input
                    id="sDays"
                    type="number"
                    min={1}
                    className="input tabular"
                    value={durationDays}
                    onChange={(e) => setDurationDays(e.target.value)}
                    required
                  />
                </div>
              </div>
              <p className={`mode-line${mode.live ? " live" : ""}`}>{mode.text}</p>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busyId === "new-stream"}
              >
                {busyId === "new-stream"
                  ? tr(lang, "Firmando…", "Signing…")
                  : mode.live
                    ? tr(lang, "Proponer nómina", "Propose payroll")
                    : tr(lang, "Crear nómina", "Create payroll")}
              </button>
            </form>
          ) : (
            <form className="sheet-card" onSubmit={handleNewEscrow}>
              <div className="row-between">
                <h2>{tr(lang, "Nuevo hito en Escrow", "New Escrow milestone")}</h2>
                <button
                  type="button"
                  className="icon-circle-btn"
                  onClick={() => setShowCreateSheet(false)}
                  aria-label={tr(lang, "Cerrar", "Close")}
                >
                  <IconX size={14} />
                </button>
              </div>
              <div className="field">
                <label htmlFor="eTitle">{tr(lang, "Entregable", "Deliverable")}</label>
                <input
                  id="eTitle"
                  className="input"
                  value={escTitle}
                  onChange={(e) => setEscTitle(e.target.value)}
                  required
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ePayee">{tr(lang, "Contratista", "Contractor")}</label>
                  <input
                    id="ePayee"
                    className="input"
                    value={escPayeeAlias}
                    onChange={(e) => setEscPayeeAlias(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="eAda">{tr(lang, "Monto (ADA)", "Amount (ADA)")}</label>
                  <input
                    id="eAda"
                    type="number"
                    min={5}
                    className="input tabular"
                    value={escAda}
                    onChange={(e) => setEscAda(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="eAddr">{tr(lang, "Dirección contratista", "Contractor address")}</label>
                <input
                  id="eAddr"
                  className="input mono"
                  style={{ fontSize: 12 }}
                  value={escPayeeAddr}
                  onChange={(e) => setEscPayeeAddr(e.target.value)}
                  required
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="eDays">{tr(lang, "Deadline (días)", "Deadline (days)")}</label>
                  <input
                    id="eDays"
                    type="number"
                    min={1}
                    className="input tabular"
                    value={escDeadlineDays}
                    onChange={(e) => setEscDeadlineDays(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="eHash">{tr(lang, "Hash entregable", "Deliverable hash")}</label>
                  <input
                    id="eHash"
                    className="input mono"
                    style={{ fontSize: 11.5 }}
                    value={escHash}
                    onChange={(e) => setEscHash(e.target.value)}
                    required
                  />
                </div>
              </div>
              <p className={`mode-line${mode.live ? " live" : ""}`}>{mode.text}</p>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busyId === "new-escrow"}
              >
                {busyId === "new-escrow"
                  ? tr(lang, "Firmando…", "Signing…")
                  : mode.live
                    ? tr(lang, "Proponer escrow", "Propose escrow")
                    : tr(lang, "Bloquear en escrow", "Lock in escrow")}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

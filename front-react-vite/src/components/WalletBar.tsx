import { useState } from "react";
import { config, missingConfig } from "../config";
import type { ApiHealth } from "../lib/api";
import { formatAda } from "../lib/provider";
import { shortHash } from "../lib/citaxProtocol";
import { connectCip30Wallet, listAvailableCip30Wallets } from "../lib/wallet";
import type { ConnectedWalletSession, InstalledWalletInfo } from "../lib/wallet";
import { IconKey, IconWallet, IconX } from "./Icons";

interface WalletBarProps {
  session: ConnectedWalletSession | null;
  onSessionChange: (session: ConnectedWalletSession | null) => void;
  apiHealth: ApiHealth | null;
}

export function WalletBar({ session, onSessionChange, apiHealth }: WalletBarProps) {
  const [open, setOpen] = useState(false);
  const [wallets] = useState<InstalledWalletInfo[]>(() => listAvailableCip30Wallets());
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");

  const missing = missingConfig();

  async function handleConnect(walletId: string) {
    setError("");
    setConnecting(true);
    try {
      const next = await connectCip30Wallet(walletId);
      onSessionChange(next);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }

  return (
    <div className="row-wrap" style={{ gap: 8 }}>
      <span
        className={`pill ${apiHealth ? "ok" : ""}`}
        title={apiHealth ? `api-rust en ${config.apiUrl}` : `api-rust offline (${config.apiUrl}) — usando modo preview`}
      >
        <span className={`status-dot ${apiHealth ? "ok" : ""}`} />
        {config.network} · {apiHealth ? "API live" : "Preview"}
      </span>

      <div className="wallet-popover-wrap">
        {session ? (
          <button type="button" className="wallet-chip" onClick={() => setOpen((v) => !v)}>
            <span className="status-dot primary" />
            <strong>{session.name}</strong>
            <span className="tabular">{formatAda(session.lovelace)}</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ink btn-sm"
            onClick={() => setOpen((v) => !v)}
          >
            <IconWallet size={14} />
            Conectar Wallet
          </button>
        )}

        {open && (
          <div className="wallet-popover" role="dialog" aria-label="Conexión de wallet CIP-30">
            <div className="row-between">
              <strong style={{ fontSize: 13 }}>Wallet CIP-30 ({config.network})</strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: 4 }}
                onClick={() => setOpen(false)}
                aria-label="Cerrar"
              >
                <IconX size={13} />
              </button>
            </div>

            {session ? (
              <div className="stack-sm">
                <div className="code-panel">
                  <div className="code-body" style={{ padding: "10px 12px" }}>
                    <div className="code-kv" style={{ gridTemplateColumns: "82px 1fr" }}>
                      <span className="code-k">wallet</span>
                      <span className="code-v">{session.name}</span>
                      <span className="code-k">balance</span>
                      <span className="code-v">{formatAda(session.lovelace)}</span>
                      <span className="code-k">key_hash</span>
                      <span className="code-v">{shortHash(session.paymentKeyHash, 12, 8)}</span>
                      <span className="code-k">collateral</span>
                      <span className="code-v">
                        {session.collateralCount > 0 ? `${session.collateralCount} UTxO` : "sin configurar"}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    onSessionChange(null);
                    setOpen(false);
                  }}
                >
                  Desconectar
                </button>
              </div>
            ) : (
              <div className="stack-sm">
                {wallets.length > 0 ? (
                  wallets.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      className="btn"
                      style={{ justifyContent: "space-between" }}
                      disabled={connecting}
                      onClick={() => handleConnect(w.id)}
                    >
                      <span className="row-wrap" style={{ gap: 8 }}>
                        <IconKey size={14} />
                        {w.name}
                      </span>
                      <span className="pill">v{w.version}</span>
                    </button>
                  ))
                ) : (
                  <p className="card-desc">
                    No se detectaron extensiones CIP-30 en este navegador. Instalá{" "}
                    <strong>Lace</strong> o <strong>Eternl</strong> en red <code>preprod</code>.
                  </p>
                )}

                <div className="field-hint">
                  Provider: <strong>{config.provider}</strong>
                  {missing.length > 0 ? ` · falta ${missing.join(", ")} en .env` : " · configurado"}
                </div>
              </div>
            )}

            {error && <div className="note-box danger">{error}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import { config, missingConfig } from "../config";
import type { ApiHealth } from "../lib/api";
import { shortHash } from "../lib/citaxProtocol";
import { formatAda } from "../lib/provider";
import {
  getNotificationPermission,
  requestPushPermission,
  showVaultNotification,
  type BeforeInstallPromptEvent,
} from "../lib/pwa";
import { connectCip30Wallet, listAvailableCip30Wallets } from "../lib/wallet";
import type { ConnectedWalletSession, InstalledWalletInfo } from "../lib/wallet";
import { toggleLang, tr, useLang } from "../lib/i18n";
import { IconBell, IconDownload, IconKey, IconWallet, IconX } from "./Icons";

interface WalletBarProps {
  session: ConnectedWalletSession | null;
  onSessionChange: (session: ConnectedWalletSession | null) => void;
  apiHealth: ApiHealth | null;
  installPrompt: BeforeInstallPromptEvent | null;
  onInstallApp: () => Promise<void>;
}

export function WalletBar({
  session,
  onSessionChange,
  apiHealth,
  installPrompt,
  onInstallApp,
}: WalletBarProps) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [wallets] = useState<InstalledWalletInfo[]>(() => listAvailableCip30Wallets());
  const [notifPerm, setNotifPerm] = useState(() => getNotificationPermission());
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

  async function handleNotifications() {
    if (notifPerm === "granted") {
      await showVaultNotification(
        "Citax Vault",
        tr(
          lang,
          "Notificaciones activas: recibirás alertas cuando una propuesta multisig requiera tu firma.",
          "Notifications on: you'll be alerted when a multisig proposal needs your signature.",
        ),
      );
      return;
    }
    const next = await requestPushPermission();
    setNotifPerm(next);
    if (next === "granted") {
      await showVaultNotification(
        tr(lang, "Citax Vault · Alertas activadas", "Citax Vault · Alerts enabled"),
        tr(
          lang,
          "Te avisaremos ante nuevas aprobaciones multisig o vencimientos de hitos.",
          "We'll notify you about new multisig approvals or milestone deadlines.",
        ),
      );
    }
  }

  return (
    <div className="row-wrap" style={{ gap: 6 }}>
      <button
        type="button"
        className="btn btn-sm"
        style={{ padding: "0 10px", fontWeight: 700, fontSize: 11.5 }}
        title={tr(lang, "Switch to English", "Cambiar a Español")}
        aria-label={tr(lang, "Cambiar idioma a Inglés", "Switch language to Spanish")}
        onClick={toggleLang}
      >
        {lang === "en" ? "EN" : "ES"}
      </button>

      {installPrompt && (
        <button
          type="button"
          className="icon-circle-btn"
          title={tr(lang, "Instalar Citax Vault (PWA)", "Install Citax Vault (PWA)")}
          aria-label={tr(lang, "Instalar aplicación", "Install app")}
          onClick={() => void onInstallApp()}
        >
          <IconDownload size={14} />
        </button>
      )}

      {notifPerm !== "unsupported" && (
        <button
          type="button"
          className={`icon-circle-btn ${notifPerm === "granted" ? "active" : ""}`}
          title={
            notifPerm === "granted"
              ? tr(lang, "Notificaciones activas (clic para probar)", "Notifications active (click to test)")
              : tr(lang, "Activar notificaciones push", "Enable push notifications")
          }
          aria-label={tr(lang, "Notificaciones", "Notifications")}
          onClick={() => void handleNotifications()}
        >
          <IconBell size={14} />
        </button>
      )}

      <div className="wallet-popover-wrap">
        {session ? (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setOpen((v) => !v)}
          >
            <span className="status-dot primary" />
            <span>{session.name}</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ink btn-sm"
            onClick={() => setOpen((v) => !v)}
          >
            <IconWallet size={14} />
            <span>{tr(lang, "Conectar", "Connect")}</span>
          </button>
        )}

        {open && (
          <div className="wallet-popover" role="dialog" aria-label="Wallet CIP-30">
            <div className="row-between">
              <strong style={{ fontSize: 13 }}>Wallet · {config.network}</strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: 4 }}
                onClick={() => setOpen(false)}
                aria-label={tr(lang, "Cerrar", "Close")}
              >
                <IconX size={13} />
              </button>
            </div>

            {session ? (
              <div className="stack-sm">
                <div className="code-panel">
                  <div className="code-body">
                    <div className="code-kv" style={{ gridTemplateColumns: "78px 1fr" }}>
                      <span className="code-k">wallet</span>
                      <span className="code-v">{session.name}</span>
                      <span className="code-k">balance</span>
                      <span className="code-v">{formatAda(session.lovelace)}</span>
                      <span className="code-k">key_hash</span>
                      <span className="code-v">{shortHash(session.paymentKeyHash, 10, 8)}</span>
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
                  {tr(lang, "Desconectar", "Disconnect")}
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
                      onClick={() => void handleConnect(w.id)}
                    >
                      <span className="row-wrap" style={{ gap: 8 }}>
                        <IconKey size={14} />
                        {w.name}
                      </span>
                      <span className="pill">v{w.version}</span>
                    </button>
                  ))
                ) : (
                  <p className="field-hint">
                    {tr(lang, "No se detectaron wallets CIP-30. Instalá ", "No CIP-30 wallets detected. Install ")}
                    <strong>Lace</strong> {tr(lang, "o", "or")} <strong>Eternl</strong>{" "}
                    {tr(lang, "en", "on")} <code className="mono">preprod</code>.
                  </p>
                )}
              </div>
            )}

            <div className="row-between" style={{ paddingTop: 6, borderTop: "1px solid var(--border)" }}>
              <span className="field-hint">
                API: <strong>{apiHealth ? "online" : "preview"}</strong>
              </span>
              <span className="field-hint">
                {config.provider}
                {missing.length > 0 ? tr(lang, " (sin key)", " (no key)") : ""}
              </span>
            </div>

            {error && <div className="note-box danger">{error}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

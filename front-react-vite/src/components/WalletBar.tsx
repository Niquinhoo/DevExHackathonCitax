import { useEffect, useState } from "react";
import { config, missingConfig } from "../config";
import { apiClient } from "../lib/api";
import type { ApiHealth } from "../lib/api";
import { formatAda, getChainProvider } from "../lib/provider";
import { connectCip30Wallet, listAvailableCip30Wallets } from "../lib/wallet";
import type { ConnectedWalletSession, InstalledWalletInfo } from "../lib/wallet";

export function WalletBar() {
  const [wallets] = useState<InstalledWalletInfo[]>(() => listAvailableCip30Wallets());
  const [session, setSession] = useState<ConnectedWalletSession | null>(null);
  const [apiHealth, setApiHealth] = useState<ApiHealth | null>(null);
  const [error, setError] = useState<string>("");
  const [connecting, setConnecting] = useState(false);

  const missing = missingConfig();

  useEffect(() => {
    apiClient
      .health()
      .then(setApiHealth)
      .catch(() => setApiHealth(null));
  }, []);

  async function handleConnect(walletId: string) {
    setError("");
    setConnecting(true);
    try {
      const connected = await connectCip30Wallet(walletId);
      setSession(connected);
      if (missing.length === 0) {
        getChainProvider();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConnecting(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, textAlign: "left" }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span>
          Red: <strong>{config.network}</strong>
        </span>
        <span>·</span>
        <span>
          Provider: <strong>{config.provider}</strong>
          {missing.length > 0 ? ` (falta ${missing.join(", ")})` : " (ok)"}
        </span>
        <span>·</span>
        <span>
          API Rust: <strong>{apiHealth ? `online (${apiHealth.vaults_count} vaults)` : "offline"}</strong>
        </span>
      </div>

      {session ? (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span>
            Wallet: <strong>{session.name}</strong> · {formatAda(session.lovelace)} · keyHash{" "}
            <code>{session.paymentKeyHash.slice(0, 12)}...</code>
          </span>
          <button type="button" onClick={() => setSession(null)}>
            Desconectar
          </button>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          {wallets.length > 0 ? (
            wallets.map((w) => (
              <button
                key={w.id}
                type="button"
                disabled={connecting}
                onClick={() => handleConnect(w.id)}
              >
                Conectar {w.name}
              </button>
            ))
          ) : (
            <span>No se detectó wallet CIP-30 (instalá Lace o Eternl en preprod).</span>
          )}
        </div>
      )}

      {error && <div style={{ color: "#ef4444" }}>{error}</div>}
    </div>
  );
}

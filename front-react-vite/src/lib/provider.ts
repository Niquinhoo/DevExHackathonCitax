import { BlockfrostProvider, KoiosProvider } from "@meshsdk/core";
import type { IFetcher, ISubmitter, UTxO } from "@meshsdk/core";
import { config, missingConfig } from "../config";

export type CardanoProvider = IFetcher & ISubmitter;

let cachedProvider: CardanoProvider | null = null;

function demeterEndpoint(): string {
  // A path like "/chain" means the same-origin Worker proxy (key stays server-side).
  if (config.demeterUrl) return new URL(config.demeterUrl, window.location.origin).href.replace(/\/+$/, "");
  const slug =
    config.network === "mainnet"
      ? "cardano-mainnet"
      : config.network === "preview"
        ? "cardano-preview"
        : "cardano-preprod";
  return `https://${config.providerKey}.${slug}.blockfrost-m1.dmtr.host/api/v0`;
}

/**
 * Returns a single shared MeshJS provider instance configured via `.env`.
 * Supports Blockfrost, Demeter (Blockfrost-compatible), and Koios on preprod/preview/mainnet.
 */
export function getChainProvider(): CardanoProvider {
  if (cachedProvider) return cachedProvider;

  const missing = missingConfig();
  if (missing.length > 0) {
    throw new Error(
      `Faltan variables en front-react-vite/.env: ${missing.join(", ")} (ver .env.example)`
    );
  }

  if (config.provider === "koios") {
    const koiosNet =
      config.network === "mainnet"
        ? "api"
        : config.network === "preview"
          ? "preview"
          : "preprod";
    cachedProvider = new KoiosProvider(koiosNet, config.providerKey || undefined);
    return cachedProvider;
  }

  if (config.provider === "demeter") {
    // Demeter authenticates via the key in the hostname; 1-arg URL selects Mesh custom-endpoint mode.
    cachedProvider = new BlockfrostProvider(demeterEndpoint());
    return cachedProvider;
  }

  cachedProvider = new BlockfrostProvider(config.providerKey);
  return cachedProvider;
}

export function resetChainProvider(): void {
  cachedProvider = null;
}

export async function fetchAddressBalanceLovelace(address: string): Promise<{
  lovelace: bigint;
  utxos: UTxO[];
}> {
  const provider = getChainProvider();
  const utxos = await provider.fetchAddressUTxOs(address);
  let lovelace = 0n;
  for (const u of utxos) {
    for (const asset of u.output.amount) {
      if (asset.unit === "lovelace") {
        lovelace += BigInt(asset.quantity);
      }
    }
  }
  return { lovelace, utxos };
}

export function formatAda(lovelace: bigint | number): string {
  const value = typeof lovelace === "bigint" ? Number(lovelace) : lovelace;
  return `${(value / 1_000_000).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ADA`;
}

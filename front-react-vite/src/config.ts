export type CardanoNetwork = "preprod" | "preview" | "mainnet";
export type ChainProviderKind = "blockfrost" | "koios" | "demeter";

function normalizeNetwork(raw: string | undefined): CardanoNetwork {
  const v = (raw ?? "preprod").trim().toLowerCase();
  if (v === "mainnet" || v === "preview" || v === "preprod") return v;
  return "preprod";
}

function normalizeProvider(raw: string | undefined): ChainProviderKind {
  const v = (raw ?? "blockfrost").trim().toLowerCase();
  if (v === "koios" || v === "demeter" || v === "blockfrost") return v;
  return "blockfrost";
}

// Configuración leída de variables de entorno (ver .env.example).
export const config = {
  network: normalizeNetwork(import.meta.env.VITE_CARDANO_NETWORK),
  provider: normalizeProvider(import.meta.env.VITE_PROVIDER),
  providerKey: (import.meta.env.VITE_PROVIDER_KEY ?? "").trim(),
  demeterUrl: (import.meta.env.VITE_DEMETER_URL ?? "").trim(),
  apiUrl: (import.meta.env.VITE_API_URL ?? "http://localhost:8080").replace(/\/+$/, ""),
};

export function expectedWalletNetworkId(): 0 | 1 {
  return config.network === "mainnet" ? 1 : 0;
}

export function missingConfig(): string[] {
  const missing: string[] = [];
  const keyless = config.provider === "koios" || (config.provider === "demeter" && !!config.demeterUrl);
  if (!keyless && !config.providerKey) {
    missing.push("VITE_PROVIDER_KEY");
  }
  return missing;
}

export function cardanoscanBaseUrl(): string {
  switch (config.network) {
    case "mainnet":
      return "https://cardanoscan.io";
    case "preview":
      return "https://preview.cardanoscan.io";
    case "preprod":
    default:
      return "https://preprod.cardanoscan.io";
  }
}

export function cardanoscanTxUrl(txHash: string): string {
  return `${cardanoscanBaseUrl()}/transaction/${txHash}`;
}

export function cardanoscanAddressUrl(address: string): string {
  return `${cardanoscanBaseUrl()}/address/${address}`;
}

// Configuración leída de variables de entorno (ver .env.example).
export const config = {
  network: import.meta.env.VITE_CARDANO_NETWORK ?? "preprod",
  provider: (import.meta.env.VITE_PROVIDER ?? "blockfrost") as "blockfrost" | "koios" | "demeter",
  providerKey: import.meta.env.VITE_PROVIDER_KEY ?? "",
  apiUrl: import.meta.env.VITE_API_URL ?? "http://localhost:8080",
};

export function missingConfig(): string[] {
  const missing: string[] = [];
  if (config.provider !== "koios" && !config.providerKey) missing.push("VITE_PROVIDER_KEY");
  return missing;
}

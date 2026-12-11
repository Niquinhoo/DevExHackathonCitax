import { config } from "../config";

export type VaultKind = "treasury" | "smart_account";
export type ProposalKind = "spend" | "payroll" | "escrow" | "update_rules" | "close";
export type ProposalStatus = "pending" | "ready" | "submitted" | "expired";
export type StreamStatus = "active" | "claimed" | "cancelled";
export type EscrowStatus = "locked" | "approved" | "refunded";

export interface VaultMember {
  alias: string;
  key_hash: string;
  role?: string;
}

export interface VaultRules {
  per_tx_limit_lovelace?: number | null;
  period_limit_lovelace?: number | null;
  period_ms?: number | null;
  cooldown_ms?: number | null;
  allow_list?: string[];
  fee_cap_lovelace?: number | null;
  protocol_fee_bps?: number | null;
}

export interface Vault {
  id: string;
  name: string;
  kind: VaultKind;
  network: string;
  wallet_address: string;
  wallet_policy: string;
  wallet_token_name: string;
  settings_policy: string;
  admin_key_hash: string;
  threshold: number;
  members: VaultMember[];
  rules: VaultRules;
  tx_hash?: string | null;
  created_at_ms: number;
}

export interface CreateVaultPayload {
  id?: string;
  name: string;
  kind: VaultKind;
  network?: string;
  wallet_address: string;
  wallet_policy: string;
  wallet_token_name?: string;
  settings_policy: string;
  admin_key_hash?: string;
  threshold: number;
  members: VaultMember[];
  rules?: VaultRules;
  tx_hash?: string;
}

export type BatchRecipientKind = "direct" | "payroll" | "escrow";

export interface BatchRecipient {
  address: string;
  alias?: string;
  amount_lovelace: number;
  kind: BatchRecipientKind;
}

export interface Proposal {
  id: string;
  vault_id: string;
  kind: ProposalKind;
  description: string;
  recipient: string;
  amount_lovelace: number;
  fee_lovelace: number;
  recipients?: BatchRecipient[];
  tx_cbor: string;
  tx_hash?: string | null;
  threshold: number;
  signed_by: string[];
  created_by: string;
  expires_at_ms: number;
  status: ProposalStatus;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface CreateProposalPayload {
  kind: ProposalKind;
  description: string;
  recipient: string;
  amount_lovelace: number;
  fee_lovelace?: number;
  recipients?: BatchRecipient[];
  tx_cbor: string;
  signer_key_hash?: string;
  created_by?: string;
  expires_at_ms?: number;
}

export interface PayrollStream {
  id: string;
  vault_id: string;
  beneficiary_alias: string;
  beneficiary_address: string;
  beneficiary_key_hash: string;
  locker_key_hash: string;
  total_lovelace: number;
  start_time_ms: number;
  end_time_ms: number;
  recovery_time_ms: number;
  tx_hash: string;
  output_index: number;
  status: StreamStatus;
  created_at_ms: number;
}

export interface CreateStreamPayload {
  vault_id: string;
  beneficiary_alias: string;
  beneficiary_address: string;
  beneficiary_key_hash: string;
  locker_key_hash?: string;
  total_lovelace: number;
  start_time_ms: number;
  end_time_ms: number;
  recovery_time_ms: number;
  tx_hash: string;
  output_index?: number;
}

export interface MilestoneEscrow {
  id: string;
  vault_id: string;
  title: string;
  milestone_hash: string;
  payer: string;
  payee_alias: string;
  payee_address: string;
  arbiter: string;
  amount_lovelace: number;
  deadline_ms: number;
  tx_hash: string;
  output_index: number;
  status: EscrowStatus;
  settle_tx_hash?: string | null;
  created_at_ms: number;
}

export interface CreateEscrowPayload {
  vault_id: string;
  title: string;
  milestone_hash: string;
  payer: string;
  payee_alias: string;
  payee_address: string;
  arbiter: string;
  amount_lovelace: number;
  deadline_ms: number;
  tx_hash: string;
  output_index?: number;
}

export interface AuditResponse {
  vault: Vault;
  summary: {
    total_proposals: number;
    pending_proposals: number;
    ready_proposals: number;
    submitted_proposals: number;
    expired_proposals: number;
    active_streams: number;
    active_escrows: number;
    total_payroll_lovelace: number;
    total_escrow_lovelace: number;
  };
  proposals: Proposal[];
  streams: PayrollStream[];
  escrows: MilestoneEscrow[];
}

export interface AgentSimulatePayload {
  recipient: string;
  amount_lovelace: number;
  estimated_network_fee_lovelace?: number;
  simulated_spent_in_period_lovelace?: number;
  simulated_last_spend_at_ms?: number;
}

export interface PolicyCheckResult {
  rule: string;
  passed: boolean;
  detail: string;
}

export interface AgentSimulateResponse {
  vault_id: string;
  allowed: boolean;
  summary: string;
  requested_lovelace: number;
  protocol_fee_lovelace: number;
  total_outflow_lovelace: number;
  checks: PolicyCheckResult[];
}

export interface ApiHealth {
  status: string;
  network: string;
  vaults_count: number;
  proposals_count: number;
  streams_count: number;
  escrows_count: number;
}

export type ApiConnectionStatus = "idle" | "waking" | "online" | "offline";

const RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

let currentApiStatus: ApiConnectionStatus = "idle";
const apiStatusListeners = new Set<() => void>();

function setApiStatus(next: ApiConnectionStatus): void {
  if (currentApiStatus === next) return;
  currentApiStatus = next;
  for (const listener of apiStatusListeners) {
    listener();
  }
}

export function getApiStatus(): ApiConnectionStatus {
  return currentApiStatus;
}

export function subscribeApiStatus(listener: () => void): () => void {
  apiStatusListeners.add(listener);
  return () => {
    apiStatusListeners.delete(listener);
  };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 429 || status === 408;
}

function parseJsonSafely(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  // Only retry idempotent GET reads; never auto-retry POST/PATCH/DELETE (signing/submitting).
  const maxRetries = method === "GET" ? RETRY_DELAYS_MS.length : 0;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(`${config.apiUrl}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          ...(init?.headers ?? {}),
        },
      });

      if (res.ok) {
        setApiStatus("online");
        const text = await res.text();
        return parseJsonSafely(text) as T;
      }

      if (isRetryableStatus(res.status) && attempt < maxRetries) {
        setApiStatus("waking");
        await sleepMs(RETRY_DELAYS_MS[attempt]!);
        continue;
      }

      const text = await res.text();
      const data = parseJsonSafely(text);
      const errMsg =
        typeof data === "object" && data !== null && "error" in data
          ? String((data as { error: unknown }).error)
          : `HTTP ${res.status} en ${path}`;

      if (isRetryableStatus(res.status)) {
        setApiStatus("offline");
      }
      throw new Error(errMsg);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      // Fetch rejections (network error / container cold-start reset) across Chrome, Firefox & Safari.
      const isNetworkFailure =
        error.name === "TypeError" ||
        error.name === "NetworkError" ||
        /failed to fetch|load failed|networkerror/i.test(error.message);
      if (isNetworkFailure && attempt < maxRetries) {
        setApiStatus("waking");
        lastError = error;
        await sleepMs(RETRY_DELAYS_MS[attempt]!);
        continue;
      }
      if (isNetworkFailure) {
        setApiStatus("offline");
      }
      throw error;
    }
  }

  setApiStatus("offline");
  throw lastError ?? new Error(`No se pudo conectar con la API en ${path}`);
}

export const apiClient = {
  health: () => request<ApiHealth>("/health"),
  listVaults: () => request<Vault[]>("/vaults"),
  getVault: (id: string) => request<Vault>(`/vaults/${encodeURIComponent(id)}`),
  createVault: (payload: CreateVaultPayload) =>
    request<Vault>("/vaults", { method: "POST", body: JSON.stringify(payload) }),

  listVaultProposals: (vaultId: string) =>
    request<Proposal[]>(`/vaults/${encodeURIComponent(vaultId)}/proposals`),
  createProposal: (vaultId: string, payload: CreateProposalPayload) =>
    request<Proposal>(`/vaults/${encodeURIComponent(vaultId)}/proposals`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getProposal: (id: string) => request<Proposal>(`/proposals/${encodeURIComponent(id)}`),
  signProposal: (id: string, signerKeyHash: string, txCbor: string) =>
    request<Proposal>(`/proposals/${encodeURIComponent(id)}/sign`, {
      method: "POST",
      body: JSON.stringify({ signer_key_hash: signerKeyHash, tx_cbor: txCbor }),
    }),
  markProposalSubmitted: (id: string, txHash: string) =>
    request<Proposal>(`/proposals/${encodeURIComponent(id)}/submitted`, {
      method: "POST",
      body: JSON.stringify({ tx_hash: txHash }),
    }),

  listStreams: (vaultId?: string) =>
    request<PayrollStream[]>(
      vaultId ? `/streams?vault_id=${encodeURIComponent(vaultId)}` : "/streams"
    ),
  createStream: (payload: CreateStreamPayload) =>
    request<PayrollStream>("/streams", { method: "POST", body: JSON.stringify(payload) }),
  updateStreamStatus: (id: string, status: StreamStatus) =>
    request<PayrollStream>(`/streams/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  listEscrows: (vaultId?: string) =>
    request<MilestoneEscrow[]>(
      vaultId ? `/escrows?vault_id=${encodeURIComponent(vaultId)}` : "/escrows"
    ),
  createEscrow: (payload: CreateEscrowPayload) =>
    request<MilestoneEscrow>("/escrows", { method: "POST", body: JSON.stringify(payload) }),
  updateEscrowStatus: (id: string, status: EscrowStatus, settleTxHash?: string) =>
    request<MilestoneEscrow>(`/escrows/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ status, settle_tx_hash: settleTxHash }),
    }),

  getVaultAudit: (vaultId: string) =>
    request<AuditResponse>(`/audit/${encodeURIComponent(vaultId)}`),

  simulateAgentSpend: (vaultId: string, payload: AgentSimulatePayload) =>
    request<AgentSimulateResponse>(`/vaults/${encodeURIComponent(vaultId)}/agent-simulate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};

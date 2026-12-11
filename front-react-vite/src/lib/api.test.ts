import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "./api";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockFetchOnce(status: number, body: unknown) {
  const fn = vi.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  }));
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

describe("apiClient", () => {
  it("issues JSON GET/POST/PATCH requests with encoded path segments", async () => {
    const fetchHealth = mockFetchOnce(200, { status: "ok", network: "preprod", vaults_count: 1 });
    const h = await apiClient.health();
    expect(h.status).toBe("ok");
    expect(fetchHealth).toHaveBeenCalledWith(
      expect.stringMatching(/\/health$/),
      expect.objectContaining({ headers: expect.objectContaining({ "Content-Type": "application/json" }) }),
    );

    const fetchSign = mockFetchOnce(200, { id: "prop-1", status: "ready" });
    await apiClient.signProposal("prop/1", "aa".repeat(28), "84a400");
    expect(fetchSign).toHaveBeenCalledWith(
      expect.stringContaining("/proposals/prop%2F1/sign"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ signer_key_hash: "aa".repeat(28), tx_cbor: "84a400" }),
      }),
    );

    const fetchStreams = mockFetchOnce(200, []);
    await apiClient.listStreams("vault 1");
    expect(fetchStreams).toHaveBeenCalledWith(
      expect.stringContaining("/streams?vault_id=vault%201"),
      expect.any(Object),
    );

    const fetchEscrowPatch = mockFetchOnce(200, { id: "e-1", status: "approved" });
    await apiClient.updateEscrowStatus("e-1", "approved", "ab".repeat(32));
    expect(fetchEscrowPatch).toHaveBeenCalledWith(
      expect.stringContaining("/escrows/e-1"),
      expect.objectContaining({ method: "PATCH" }),
    );

    mockFetchOnce(200, { id: "v-1" });
    expect((await apiClient.getVault("v-1")).id).toBe("v-1");
    mockFetchOnce(201, { id: "v-2" });
    await apiClient.createVault({
      name: "V",
      kind: "treasury",
      wallet_address: "addr",
      wallet_policy: "aa",
      settings_policy: "bb",
      threshold: 1,
      members: [],
    });
    mockFetchOnce(200, []);
    await apiClient.listVaultProposals("v-1");
    mockFetchOnce(201, { id: "p-1" });
    await apiClient.createProposal("v-1", {
      kind: "spend",
      description: "pay",
      recipient: "addr",
      amount_lovelace: 10,
      tx_cbor: "84",
    });
    mockFetchOnce(200, { id: "p-1" });
    await apiClient.getProposal("p-1");
    mockFetchOnce(200, { id: "p-1", status: "submitted" });
    await apiClient.markProposalSubmitted("p-1", "ab".repeat(32));
    mockFetchOnce(200, []);
    await apiClient.listStreams();
    mockFetchOnce(201, { id: "s-1" });
    await apiClient.createStream({
      vault_id: "v-1",
      beneficiary_alias: "dev",
      beneficiary_address: "addr",
      beneficiary_key_hash: "aa",
      total_lovelace: 100,
      start_time_ms: 1,
      end_time_ms: 2,
      recovery_time_ms: 3,
      tx_hash: "ab",
    });
    mockFetchOnce(200, { id: "s-1", status: "claimed" });
    await apiClient.updateStreamStatus("s-1", "claimed");
    mockFetchOnce(200, []);
    await apiClient.listEscrows();
    mockFetchOnce(200, []);
    await apiClient.listEscrows("v-1");
    mockFetchOnce(201, { id: "e-1" });
    await apiClient.createEscrow({
      vault_id: "v-1",
      title: "M1",
      milestone_hash: "ab",
      payer: "aa",
      payee_alias: "dev",
      payee_address: "addr",
      arbiter: "bb",
      amount_lovelace: 100,
      deadline_ms: 2,
      tx_hash: "ab",
    });
    mockFetchOnce(200, { allowed: true });
    await apiClient.simulateAgentSpend("v-1", { recipient: "addr", amount_lovelace: 10 });
  });

  it("surfaces backend error messages and falls back to HTTP status when absent", async () => {
    mockFetchOnce(400, { error: "threshold must be <= members" });
    await expect(apiClient.listVaults()).rejects.toThrow("threshold must be <= members");

    // GETs retry 5xx with backoff before failing; fake timers skip the waits.
    vi.useFakeTimers();
    const fetch502 = mockFetchOnce(502, undefined);
    const failed = expect(apiClient.getVaultAudit("v-1")).rejects.toThrow(/HTTP 502/);
    await vi.runAllTimersAsync();
    await failed;
    vi.useRealTimers();
    expect(fetch502.mock.calls.length).toBeGreaterThan(1);
  });
});

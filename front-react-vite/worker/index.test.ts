import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("front-react-vite Cloudflare Worker (/chain/* proxy)", () => {
  it("delegates non-/chain/* requests directly to ASSETS", async () => {
    const assetsFetch = vi.fn(async () => new Response("<html>ok</html>", { status: 200 }));
    const req = new Request("https://citax.example/audit/vault-1");
    const res = await worker.fetch(req, { ASSETS: { fetch: assetsFetch } });
    expect(res.status).toBe(200);
    expect(assetsFetch).toHaveBeenCalledWith(req);
  });

  it("returns 503 when DEMETER_URL secret is not configured", async () => {
    const assetsFetch = vi.fn();
    const res = await worker.fetch(new Request("https://citax.example/chain/epochs/latest"), {
      ASSETS: { fetch: assetsFetch },
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "DEMETER_URL secret not configured" });
  });

  it("rejects HTTP methods other than GET and POST with 405", async () => {
    const res = await worker.fetch(
      new Request("https://citax.example/chain/epochs/latest", { method: "DELETE" }),
      { ASSETS: { fetch: vi.fn() }, DEMETER_URL: "https://demeter.example/api/v0" },
    );
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET, POST");
  });

  it("returns 500 (not a 1101 crash) when DEMETER_URL is a bare key instead of a URL", async () => {
    const upstreamMock = vi.fn();
    globalThis.fetch = upstreamMock as unknown as typeof fetch;
    const res = await worker.fetch(new Request("https://citax.example/chain/epochs/latest"), {
      ASSETS: { fetch: vi.fn() },
      DEMETER_URL: "dmtr_bare_key_only",
    });
    expect(res.status).toBe(500);
    const body = (await res.json()) as { error: string };
    expect(body.error).toMatch(/full Demeter endpoint URL/);
    expect(body.error).not.toContain("dmtr_bare_key_only");
    expect(upstreamMock).not.toHaveBeenCalled();
  });

  it("proxies GET/POST to DEMETER_URL, strips trailing slashes, forwards query & strips set-cookie", async () => {
    const upstreamMock = vi.fn(async () => {
      const headers = new Headers({ "content-type": "application/json", "set-cookie": "secret=1" });
      return new Response(JSON.stringify({ epoch: 42 }), { status: 200, headers });
    });
    globalThis.fetch = upstreamMock as unknown as typeof fetch;

    const req = new Request("https://citax.example/chain/epochs/latest?count=1", {
      method: "GET",
      headers: { accept: "application/json", "x-ignored": "nope" },
    });
    const res = await worker.fetch(req, {
      ASSETS: { fetch: vi.fn() },
      DEMETER_URL: "https://key.cardano-preprod.blockfrost-m1.dmtr.host/api/v0///",
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await res.json()).toEqual({ epoch: 42 });

    const [upstreamUrl, init] = upstreamMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(upstreamUrl).toBe("https://key.cardano-preprod.blockfrost-m1.dmtr.host/api/v0/epochs/latest?count=1");
    expect((init.headers as Headers).get("accept")).toBe("application/json");
    expect((init.headers as Headers).get("x-ignored")).toBeNull();

    const postMock = vi.fn(async () => new Response('"txhash"', { status: 200 }));
    globalThis.fetch = postMock as unknown as typeof fetch;
    const postRes = await worker.fetch(
      new Request("https://citax.example/chain/tx/submit", {
        method: "POST",
        headers: { "content-type": "application/cbor" },
        body: new Uint8Array([0x84, 0xa4]),
      }),
      { ASSETS: { fetch: vi.fn() }, DEMETER_URL: "https://demeter.example/api/v0" },
    );
    expect(postRes.status).toBe(200);
    const [postUrl, postInit] = postMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(postUrl).toBe("https://demeter.example/api/v0/tx/submit");
    expect(postInit.method).toBe("POST");
    expect((postInit.headers as Headers).get("content-type")).toBe("application/cbor");
  });
});

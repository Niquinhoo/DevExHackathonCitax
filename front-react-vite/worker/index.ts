// Cloudflare Worker for the front. Static assets are served by the platform;
// this script only runs for /chain/* (see wrangler.jsonc run_worker_first).
//
// /chain/<path> -> ${DEMETER_URL}/<path>. DEMETER_URL is a Worker secret holding
// the Demeter Blockfrost-compatible endpoint, e.g.
//   https://<dmtr-key>.cardano-preprod.blockfrost-m1.dmtr.host/api/v0
// The key lives in that hostname, so it must never reach the browser bundle.

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  DEMETER_URL?: string;
}

const PREFIX = "/chain";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(`${PREFIX}/`)) return env.ASSETS.fetch(request);

    if (!env.DEMETER_URL) {
      return Response.json({ error: "DEMETER_URL secret not configured" }, { status: 503 });
    }
    // Blockfrost API surface used by Mesh: reads (GET) and tx submit (POST).
    if (request.method !== "GET" && request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET, POST" } });
    }

    const upstream = `${env.DEMETER_URL.replace(/\/+$/, "")}${url.pathname.slice(PREFIX.length)}${url.search}`;
    const headers = new Headers();
    for (const name of ["content-type", "accept"]) {
      const v = request.headers.get(name);
      if (v) headers.set(name, v);
    }
    const res = await fetch(upstream, {
      method: request.method,
      headers,
      body: request.method === "POST" ? request.body : undefined,
    });
    // Pass status/body through; drop upstream cookies.
    const out = new Response(res.body, res);
    out.headers.delete("set-cookie");
    return out;
  },
};

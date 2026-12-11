import { Container, getContainer } from "@cloudflare/containers";

export class ApiContainer extends Container {
  defaultPort = 8080; // API_PORT in the Dockerfile
  // shortcut: container disk is ephemeral, so vaults/proposals reset when it sleeps.
  // Long idle window covers the demo; upgrade to R2/DO-backed state if it must persist.
  sleepAfter = "24h";
}

interface Env {
  API: DurableObjectNamespace<ApiContainer>;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Single named instance so every request sees the same in-memory state.
    return getContainer(env.API, "main").fetch(request);
  },
};

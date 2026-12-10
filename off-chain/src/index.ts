// Library entry point: the browser-safe Citax Vault core, importable from a
// frontend (front-react-vite) or a backend:
//
//   import { buildFundPayrollFromVaultTx, ProtocolSettings } from "devexhackathoncitax-off-chain";
//
// Node-only helpers (env loading, wallet from mnemonic, deployment files) live
// behind the "devexhackathoncitax-off-chain/node" subpath so they never reach
// a browser bundle.
export * from "./blueprint.js";
export * from "./protocol-settings.js";
export * from "./payroll.js";
export * from "./escrow.js";
export * from "./vault.js";

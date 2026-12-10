import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    nodePolyfills({
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
      protocolImports: true,
    }),
  ],
  // The off-chain package is linked from ../off-chain with its own node_modules:
  // one Mesh instance only, or wallet/tx objects stop matching across the boundary.
  resolve: {
    // Keep linked files under this node_modules so the polyfill shims injected
    // into them (Buffer, process) resolve from here.
    preserveSymlinks: true,
    dedupe: ["@meshsdk/core", "@meshsdk/core-cst", "@meshsdk/common", "@meshsdk/transaction", "@meshsdk/wallet", "@meshsdk/provider"],
  },
  define: {
    global: "globalThis",
  },
  build: {
    target: "esnext",
  },
});

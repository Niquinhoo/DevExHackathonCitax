import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    pool: "threads",
    maxWorkers: 1,
    isolate: false,
    include: ["src/**/*.test.ts", "worker/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: "./coverage",
      include: ["src/config.ts", "src/lib/citaxProtocol.ts", "src/lib/api.ts", "src/lib/provider.ts", "worker/**/*.ts"],
      exclude: ["**/*.test.ts"],
    },
  },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Run test files sequentially so multiple Yaci DevKit E2E suites never race
    // against the single-threaded Yaci faucet during `just test`.
    fileParallelism: false,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      reportsDirectory: "./coverage",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts", "src/blueprint.generated.ts", "src/cli.ts", "src/index.ts"],
    },
  },
});

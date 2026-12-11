import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Run test files sequentially so multiple Yaci DevKit E2E suites never race
    // against the single-threaded Yaci faucet during `just test`.
    fileParallelism: false,
  },
});

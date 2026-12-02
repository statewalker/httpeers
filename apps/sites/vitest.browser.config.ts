import { defineConfig } from "vitest/config";

// Chromium through Playwright: `pnpm test:browser`. Kept out of `pnpm test`, which runs no browser.
export default defineConfig({
  test: { include: ["tests-browser/**/*.test.ts"], testTimeout: 30_000, hookTimeout: 60_000 },
});

import { configDefaults, defineConfig } from "vitest/config";

// `pnpm test` runs no browser: tests-browser/ is `pnpm test:browser` (vitest.browser.config.ts).
export default defineConfig({
  test: { testTimeout: 15_000, exclude: [...configDefaults.exclude, "tests-browser/**"] },
});

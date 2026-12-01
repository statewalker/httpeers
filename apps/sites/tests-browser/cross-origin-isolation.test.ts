/**
 * The point of `_headers` for live cells and demos: a page is cross-origin isolated on its FIRST
 * load, with no service-worker shim and no reload. Only a browser can say so.
 *
 *   pnpm --filter @statewalker/httpeers-sites test:browser
 *
 * Served on `localhost` (a secure context, as `https://` is in production), from an in-memory
 * site named after it.
 */
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { type Browser, chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/serve.js";

let server: ReturnType<typeof serve>;
let browser: Browser;
let origin: string;

beforeAll(async () => {
  const files = new MemFilesApi({
    initialFiles: {
      "/localhost/index.html": "<!doctype html><title>isolated</title><p>site</p>",
      "/localhost/plain/index.html": "<!doctype html><title>plain</title><p>no headers</p>",
      "/localhost/_headers": [
        "/",
        "  Cross-Origin-Opener-Policy: same-origin",
        "  Cross-Origin-Embedder-Policy: require-corp",
      ].join("\n"),
    },
  });
  const app = createApp({ files, cacheTtlMs: 0 });
  const port = await new Promise<number>((resolve) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info: AddressInfo) =>
      resolve(info.port),
    );
  });
  origin = `http://localhost:${port}`;
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  server?.close();
});

describe("_headers in Chromium", () => {
  it("makes a page cross-origin isolated on its first load", async () => {
    const page = await browser.newPage();
    await page.goto(`${origin}/`);
    expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(true);
    expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe("function");
    await page.close();
  });

  it("leaves a page no rule names as it was", async () => {
    const page = await browser.newPage();
    await page.goto(`${origin}/plain/`);
    expect(await page.evaluate(() => globalThis.crossOriginIsolated)).toBe(false);
    await page.close();
  });
});

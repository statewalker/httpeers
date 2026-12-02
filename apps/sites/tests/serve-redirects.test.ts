import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/serve.js";
import { matchRedirect, parseRedirectsFile } from "../src/site-rules.js";

/** A small site with both files, as the site kit emits them. */
const FIXTURE = {
  "/abc.net/index.html": "home",
  "/abc.net/docs/index.html": "docs",
  "/abc.net/docs/start.html": "start",
  "/abc.net/old.html": "stale copy",
  "/abc.net/app/index.html": "app shell",
  "/abc.net/_redirects": [
    "# moved pages",
    "/old            /new-page        301",
    "/guide/*        /docs/:splat     301",
    "/blog/:year/:slug  /posts/:slug?y=:year  302",
    "/temp           https://example.com/away",
    "/app/*          /app/index.html  200",
    "/guide/first    /never           301",
  ].join("\n"),
  "/abc.net/_headers": [
    "/*",
    "  Cross-Origin-Opener-Policy: same-origin",
    "  Cross-Origin-Embedder-Policy: credentialless",
    "/docs/*",
    "  X-Robots-Tag: noindex",
    "  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'",
  ].join("\n"),
};

function app(files: Record<string, string> = FIXTURE) {
  return createApp({ files: new MemFilesApi({ initialFiles: files }), cacheTtlMs: 0 });
}

const H = { headers: { Host: "abc.net" } };

describe("_redirects and _headers on a fixture site", () => {
  it.each([
    ["/old", 301, "/new-page"],
    ["/old?x=1", 301, "/new-page?x=1"],
    ["/guide/a/b", 301, "/docs/a/b"],
    ["/guide/first", 301, "/docs/first"],
    ["/blog/2026/hello", 302, "/posts/hello?y=2026"],
    ["/temp", 302, "https://example.com/away"],
  ])("%s answers %i to %s", async (path, status, location) => {
    const res = await app().request(path, H);
    expect(res.status).toBe(status);
    expect(res.headers.get("location")).toBe(location);
  });

  it("redirects before serving a file that exists at the path", async () => {
    const res = await app().request("/old.html", H);
    expect(res.status).toBe(200);
    expect((await app().request("/old", H)).status).toBe(301);
  });

  it("rewrites with 200: the target's file at the asked URL", async () => {
    const res = await app().request("/app/settings/profile", H);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("app shell");
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });

  it("gives every served page the site's headers, and docs their own", async () => {
    const home = await app().request("/", H);
    expect(home.headers.get("cross-origin-embedder-policy")).toBe("credentialless");
    expect(home.headers.get("x-robots-tag")).toBeNull();
    const docs = await app().request("/docs/start", H);
    expect(docs.status).toBe(200);
    expect(docs.headers.get("x-robots-tag")).toBe("noindex");
    expect(docs.headers.get("content-security-policy")).toBe(
      "default-src 'self'; frame-ancestors 'none'",
    );
  });

  it("does not put _headers on a redirect", async () => {
    const res = await app().request("/old", H);
    expect(res.headers.get("cross-origin-opener-policy")).toBeNull();
  });

  it("never serves the file itself", async () => {
    expect((await app().request("/_redirects", H)).status).toBe(404);
  });

  it("keeps the directory redirect for paths no rule names", async () => {
    const res = await app().request("/docs", H);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("/docs/");
  });

  it("serves a site without the files exactly as before", async () => {
    const res = await app({ "/abc.net/index.html": "home" }).request("/", H);
    expect(res.status).toBe(200);
    expect(res.headers.get("cross-origin-opener-policy")).toBeNull();
  });
});

describe("parseRedirectsFile", () => {
  it("defaults to 302, as Cloudflare does, and accepts Netlify's `!`", () => {
    expect(parseRedirectsFile("/a /b\n/c /d 301!\n")).toEqual({
      rules: [
        { from: "/a", to: "/b", status: 302 },
        { from: "/c", to: "/d", status: 301 },
      ],
    });
  });

  it("drops lines it cannot apply, one by one, with a warning", () => {
    const warn = vi.fn();
    const parsed = parseRedirectsFile(
      [
        "/ok /fine 308",
        "/a",
        "/b /c 404",
        "https://other.net/* /x 301",
        "/d https://other.net/ 200",
        "/e /f 301 extra",
        "/g ftp://x 301",
      ].join("\n"),
      warn,
    );
    expect(parsed).toEqual({ rules: [{ from: "/ok", to: "/fine", status: 308 }] });
    expect(warn).toHaveBeenCalledTimes(6);
  });

  it("refuses a file over Cloudflare's limits", () => {
    const lines = (n: number, from: (i: number) => string) =>
      Array.from({ length: n }, (_, i) => `${from(i)} /x 301`).join("\n");
    expect(parseRedirectsFile(lines(2_000, (i) => `/s${i}`))).not.toHaveProperty("error");
    expect(parseRedirectsFile(lines(2_001, (i) => `/s${i}`))).toHaveProperty("error");
    expect(parseRedirectsFile(lines(100, (i) => `/d${i}/*`))).not.toHaveProperty("error");
    expect(parseRedirectsFile(lines(101, (i) => `/d${i}/*`))).toHaveProperty("error");
    expect(parseRedirectsFile(`/a /${"b".repeat(1_001)}`)).toHaveProperty("error");
  });
});

describe("matchRedirect", () => {
  it("takes the first matching rule", () => {
    const parsed = parseRedirectsFile("/a/* /one 301\n/a/b /two 301");
    if ("error" in parsed) throw new Error(parsed.error);
    expect(matchRedirect(parsed.rules, "/a/b", "")).toEqual({ status: 301, location: "/one" });
  });

  it("never turns a path target into another host through the splat", () => {
    const parsed = parseRedirectsFile("/old/* /:splat 301");
    if ("error" in parsed) throw new Error(parsed.error);
    // `new URL(...).pathname` keeps `//` and turns `\` into `/`: both reach the rule as `//`.
    expect(new URL("http://a.net/old/\\evil.com").pathname).toBe("/old//evil.com");
    for (const path of [
      "/old//evil.com",
      "/old///evil.com",
      "/old/\\evil.com",
      "/old/\\/evil.com",
    ]) {
      expect(matchRedirect(parsed.rules, path, "")).toEqual({ status: 301, location: "/evil.com" });
    }
  });

  it("keeps an absolute target as the site wrote it", () => {
    const parsed = parseRedirectsFile("/out/* https://example.com/:splat 302");
    if ("error" in parsed) throw new Error(parsed.error);
    expect(matchRedirect(parsed.rules, "/out/x", "")).toEqual({
      status: 302,
      location: "https://example.com/x",
    });
  });
});

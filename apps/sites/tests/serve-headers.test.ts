import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/serve.js";
import { headerChanges, parseHeadersFile } from "../src/site-rules.js";

function app(files: Record<string, string>) {
  return createApp({ files: new MemFilesApi({ initialFiles: files }), cacheTtlMs: 0 });
}

const H = (headers: Record<string, string> = {}) => ({ headers: { Host: "abc.net", ...headers } });

describe("_headers", () => {
  it("adds the headers of a matching rule to a served file", async () => {
    const res = await app({
      "/abc.net/index.html": "home",
      "/abc.net/_headers": [
        "/*",
        "  Cross-Origin-Opener-Policy: same-origin",
        "  Cross-Origin-Embedder-Policy: require-corp",
      ].join("\n"),
    }).request("/", H());
    expect(res.status).toBe(200);
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(res.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
  });
});

describe("_headers on the wire", () => {
  const files = {
    "/abc.net/index.html": "home",
    "/abc.net/app.js": "x",
    "/abc.net/_headers": [
      "# isolation for the whole site",
      "/*",
      "  Cross-Origin-Opener-Policy: same-origin",
      "  X-Note: one",
      "/app.js",
      "  X-Note: two",
      "  ! Cache-Control",
      "  ETag: forged",
      "  Content-Length: 99",
    ].join("\n"),
  };

  it("applies every matching rule in file order, joining a repeated header", async () => {
    const res = await app(files).request("/app.js", H());
    expect(res.headers.get("x-note")).toBe("one, two");
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin");
  });

  it("removes a header with `! Name`, including the host's own", async () => {
    const res = await app(files).request("/app.js", H());
    expect(res.headers.get("cache-control")).toBeNull();
    expect((await app(files).request("/", H())).headers.get("cache-control")).toBe(
      "public, no-cache",
    );
  });

  it("cannot set the headers that describe the body", async () => {
    const res = await app(files).request("/app.js", H());
    expect(res.headers.get("etag")).toMatch(/^W\//);
    expect(res.headers.get("content-length")).toBe("1");
  });

  it("applies to 304 and 206 answers alike", async () => {
    // One app: each in-memory store dates its files when it is made, and so its ETags.
    const site = app(files);
    const first = await site.request("/app.js", H());
    const etag = first.headers.get("etag") as string;
    const notModified = await site.request("/app.js", H({ "If-None-Match": etag }));
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("x-note")).toBe("one, two");
    const partial = await site.request("/app.js", H({ Range: "bytes=0-0" }));
    expect(partial.status).toBe(206);
    expect(partial.headers.get("x-note")).toBe("one, two");
  });

  it("leaves 404 answers alone", async () => {
    const res = await app(files).request("/missing", H());
    expect(res.status).toBe(404);
    expect(res.headers.get("x-note")).toBeNull();
  });

  it("never serves the file itself", async () => {
    const res = await app(files).request("/_headers", H());
    expect(res.status).toBe(404);
  });

  it("ignores a malformed file, loudly, and serves the site as without it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await app({
      "/abc.net/index.html": "home",
      "/abc.net/_headers": "/*\n  no colon here\n",
    }).request("/", H());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, no-cache");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("malformed _headers"));
    warn.mockRestore();
  });

  it("takes a re-published file within the cache TTL", async () => {
    vi.useFakeTimers();
    try {
      const api = new MemFilesApi({
        initialFiles: { "/abc.net/index.html": "home", "/abc.net/_headers": "/\n  X-V: 1\n" },
      });
      const cached = createApp({ files: api, cacheTtlMs: 1_000 });
      expect((await cached.request("/", H())).headers.get("x-v")).toBe("1");
      await api.write("/abc.net/_headers", [new TextEncoder().encode("/\n  X-V: 2\n")]);
      expect((await cached.request("/", H())).headers.get("x-v")).toBe("1");
      vi.advanceTimersByTime(1_001);
      expect((await cached.request("/", H())).headers.get("x-v")).toBe("2");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("parseHeadersFile", () => {
  it("reads rules, headers and removals", () => {
    expect(parseHeadersFile("/a/*\n  X-A: 1\n  ! X-B\nhttps://abc.net/b\n\tX-C: a: b\n")).toEqual({
      rules: [
        { pattern: "/a/*", set: [["X-A", "1"]], remove: ["X-B"] },
        { pattern: "https://abc.net/b", set: [["X-C", "a: b"]], remove: [] },
      ],
    });
  });

  it("refuses a header before any pattern, and a pattern that is no path", () => {
    expect(parseHeadersFile("  X-A: 1\n")).toHaveProperty("error");
    expect(parseHeadersFile("a/b\n  X-A: 1\n")).toHaveProperty("error");
  });

  it("refuses a file over Cloudflare's limits: 100 rules, 2,000 characters a line", () => {
    const rules = (n: number) => Array.from({ length: n }, (_, i) => `/p${i}\n  X: 1`).join("\n");
    expect(parseHeadersFile(rules(100))).not.toHaveProperty("error");
    expect(parseHeadersFile(rules(101))).toHaveProperty("error");
    expect(parseHeadersFile(`/\n  X: ${"v".repeat(1_995)}`)).not.toHaveProperty("error");
    expect(parseHeadersFile(`/\n  X: ${"v".repeat(1_996)}`)).toHaveProperty("error");
  });
});

describe("headerChanges", () => {
  const rules = (text: string) => {
    const parsed = parseHeadersFile(text);
    if ("error" in parsed) throw new Error(parsed.error);
    return parsed.rules;
  };

  it.each([
    ["/a/*", "/a/b/c", true],
    ["/a/*", "/a", false],
    ["/a/:name/x", "/a/b/x", true],
    ["/a/:name/x", "/a/b/c/x", false],
    ["/a.html", "/aXhtml", false],
    ["https://abc.net/*", "/x", true],
    ["https://:sub.net/*", "/x", true],
    ["https://other.net/*", "/x", false],
  ])("%s matches %s: %s", (pattern, path, matches) => {
    const { set } = headerChanges(rules(`${pattern}\n  X: 1`), "abc.net", path);
    expect(set.has("X")).toBe(matches);
  });

  it("puts what a pattern bound into the values", () => {
    const { set } = headerChanges(
      rules("/u/:user/*\n  Link: </:user/:splat>"),
      "abc.net",
      "/u/ann/p/q",
    );
    expect(set.get("Link")).toBe("</ann/p/q>");
  });

  it("lets a later rule set again what an earlier one removed", () => {
    const { set, remove } = headerChanges(rules("/*\n  ! X\n/a\n  X: 2"), "abc.net", "/a");
    expect(set.get("X")).toBe("2");
    expect(remove.has("x")).toBe(false);
  });
});

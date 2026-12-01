# @statewalker/httpeers-sites

## What it is

The static-site host behind `*.httpeers.net`. A site is a **first-level prefix
in an S3 bucket, named after its domain**: `abc.httpeers.net/index.html` under
the bucket's prefix. The `Host` header names the prefix, so publishing a site
is writing files — no DNS record, no certificate, no ingress edit, no restart.
Private: deployed as a container image, never published.

## Layout

| File | What it is |
|---|---|
| `src/main.ts` | the process: reads the environment, starts the server |
| `src/host.ts` | `Host` header → site name, validated |
| `src/resolve.ts` | request path → candidate files (pure, table-tested) |
| `src/lookup.ts` | candidate → a file that exists |
| `src/serve.ts` | the Hono app: status, headers, body |
| `src/range.ts`, `src/cache.ts`, `src/content-type.ts` | byte ranges, the resolution cache, media types |
| `src/site-config.ts` | per-site options from `.site/config.json` |
| `src/site-rules.ts` | per-site `_headers` and `_redirects`: parsing and matching (pure), reading |
| `src/store.ts` | the only module that knows the storage backend (`s3`, `node`, `mem`) |
| `Dockerfile` | the image (build context: the repository root) |

## How to run it

Against a local directory, where `./www/localhost/index.html` is the site for
`http://localhost:3000/`:

```sh
SITES_ADAPTER=node SITES_ROOT=$PWD/www pnpm --filter @statewalker/httpeers-sites dev
```

In production it runs as `ghcr.io/statewalker/httpeers-sites` behind Caddy, on
RustFS (S3); see [`deploy/README.md`](../../deploy/README.md). To publish a
site, write its files under `<domain>/` in the bucket; `tools/publish` does it
from a folder.

## Why it is the way it is

### The host name is the storage prefix

There is no index to build, nothing to invalidate on publish, and no collision
between sites, because storage keys are unique. The cost is that the `Host`
header becomes a path, so `host.ts` accepts only a valid lowercase host name
(labels of `[a-z0-9-]`, no traversal). Caddy already restricts it, but the app
must not depend on the proxy for correctness: publishing port 3000 directly
would remove that guarantee.

### Resolution is cached, contents are not

Finding a file can take up to three `stats()` probes (`/foo`, `/foo.html`,
`/foo/index.html`). The answer is cached for `SITES_CACHE_TTL_MS` (60 s) in a
bounded map; file bodies never are. There is no publish hook, so a re-published
file can take up to one TTL to appear. Set `SITES_CACHE_TTL_MS=0` while
iterating.

### Responses revalidate by default

A site's `Cache-Control` defaults to `no-cache` ("revalidate every time"), with
a weak `ETag` from size and mtime, so repeat requests cost a 304. Nothing
guarantees a site's assets are content-hashed, and a long `max-age` would leave
a re-published stylesheet stale with no way to flush it. A site whose build
hashes file names opts into real caching in `.site/config.json`:

```json
{ "spa": false, "notFound": "/404.html", "cacheControl": "public, max-age=31536000, immutable" }
```

When only some files are content-hashed, `cacheRules` gives them their own
`Cache-Control` by path prefix (the longest matching prefix wins; other paths keep
`cacheControl`):

```json
{ "cacheRules": [{ "prefix": "/_astro/", "cacheControl": "public, max-age=31536000, immutable" }] }
```

`precompressed: true` serves `<file>.br` or `<file>.gz`, when the site publishes
one beside a file, to clients that accept that encoding, with
`Content-Encoding` and `Vary: Accept-Encoding`. The client's q-values pick the
encoding (br first at equal q). Each encoding has its own `ETag`, and a range
request is answered from the file itself. The copies are served as they are, so a
publish must regenerate them with their files: an `app.js.br` left from an earlier
build keeps being served for `app.js`. Off by default: it costs a
lookup per encoding for each file served (cached like resolutions). Caddy in front
does not compress, so a site that wants compression publishes the copies itself.

`spa: true` serves `/index.html` with 200 for unmatched paths. The `.site/`
directory itself is never served.

`cors` lists the origins whose pages may read the site from their scripts, or
`["*"]` for any:

```json
{ "cors": ["https://peershare.httpeers.net"] }
```

An origin is `scheme://host[:port]`. Entries are normalised the way browsers send
them (`https://A.example/` matches `https://a.example`). Entries that are not an
origin are dropped one by one with a warning, and so is `null`: it is the origin of
every sandboxed frame and `data:` or `file:` page.

- **A request from a listed origin** gets `Access-Control-Allow-Origin` on every
  response, including redirects, 304s, ranges and 404s.
- **A site that lists specific origins** sends `Vary: Origin` on every response,
  allowed or not, so a shared cache never hands one origin's answer to another.
- **A preflight from a listed origin** (`OPTIONS` with
  `Access-Control-Request-Method`) gets a 204: `GET, HEAD`, the headers it asked
  for, cached for 10 minutes.
- **Everything else is as before:** any other `OPTIONS`, and other origins, get
  no grant and a 405 for `OPTIONS`. Other methods are 405 for everyone, before the
  host is even looked at; the site stays read-only.

A change to `cors` reaches normal responses within the config cache's TTL (60 s
by default). Browsers may keep a preflight answer for up to 10 minutes. A malformed file is ignored with a warning
(`sites: <site> has a malformed .site/config.json, ignoring it: …`), so a typo
does not take a site offline.

### `_headers` and `_redirects`

A site sets its own response headers and redirects with two files at its root, in the format
Cloudflare (Workers static assets, Pages) and Netlify read, so a build that emits them works on
either host unchanged. Both are read and cached like `.site/config.json` (a re-publish takes effect
within the config TTL), neither is ever served, and a site without them behaves as before.

```
# _headers
/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: credentialless
/docs/*
  X-Robots-Tag: noindex
  ! Cache-Control
https://abc.httpeers.net/embed/*
  Content-Security-Policy: frame-ancestors https://example.com
```

- **Patterns.** A line at column 0 is a path, or an absolute URL that also matches the host (its
  scheme is not compared: TLS ends at Caddy). `*` is a splat (any characters, `/` included),
  `:name` one path segment; `:splat` and `:name` can be used in values.
- **Rules.** Every matching rule applies, in file order. A header set twice is joined with `, `.
  `! Name` removes a header, the host's own `Cache-Control` included. CORS headers come from
  `.site/config.json` and are added after the file's.
- **What it applies to.** Responses served from a file with 200, 206 and 304, matched on the
  request's URL. Not 404 pages, redirects or errors. `Content-Length`, `Content-Encoding`,
  `Content-Range` and `ETag` describe the body the host sends, so the file can neither set nor
  remove them.
- **Limits, as on Cloudflare.** At most 100 rules and 2,000 characters a line. A file over them,
  or with a line that is neither a pattern, `Name: value` nor `! Name`, is ignored as a whole,
  with a warning (`sites: <site> has a malformed _headers, ignoring it: …`).

```
# _redirects
/old            /new-page          301
/guide/*        /docs/:splat       301
/blog/:y/:slug  /posts/:slug?y=:y  302
/app/*          /app/index.html    200
```

- **`from to [status]`.** `from` is a site path (`*` and `:name` as above; domain-level redirects
  are Caddy's), `to` a path or an `http(s)` URL with the placeholders filled in. The status is
  301, 302, 303, 307 or 308, or 200 for a rewrite: the target path is served at the asked URL.
  **The default is 302**, as on Cloudflare; Netlify's is 301, so a build should always write it.
- **The first matching rule wins**, and rules apply **before files**: a redirect for a path that
  also exists as a file is followed (Cloudflare's order; Netlify's `301!` "force" is accepted and
  means the same). The request's query string is kept when `to` has none of its own.
- **Limits, as on Cloudflare.** 2,000 static and 100 dynamic rules, 1,000 characters a line: over
  them, the file is ignored with a warning. A line that cannot apply (no target, an unknown status,
  a 200 to another host, an absolute `from`) is dropped on its own, with a warning.

## What will surprise you

- **`/foo` with only `/foo/index.html` returns 301 to `/foo/`.** Serving the
  body at `/foo` would break every relative link in it — `img.png` resolves to
  `/img.png`, not `/foo/img.png` — and the symptom would be missing images, not
  anything that looks like routing.
- **A missing file is a 404, never a 200 with an empty body.** The storage API
  returns an empty stream for a path that does not exist rather than throwing,
  so existence is always checked with `stats()` first.
- **Missing S3 settings fail at startup**, naming them:
  `sites: S3_BUCKET, S3_ACCESS_KEY_ID are required for SITES_ADAPTER=s3`.
- **Path-style S3 addressing is forced**, as RustFS and other self-hosted S3
  servers require; virtual-host addressing would look up `<bucket>.rustfs` as a
  host name.

## Reference

### Commands

| Command | What it does |
|---|---|
| `pnpm --filter @statewalker/httpeers-sites dev` | run from source with `tsx` |
| `pnpm --filter @statewalker/httpeers-sites build` / `start` | compile to `dist/`, run `dist/main.js` |
| `pnpm --filter @statewalker/httpeers-sites test` | the tests |
| `pnpm --filter @statewalker/httpeers-sites test:browser` | `_headers` in Chromium: a page cross-origin isolated on its first load (nightly) |
| `docker build -f apps/sites/Dockerfile .` | the image, from the repository root |

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `SITES_PORT` | `3000` | the port to listen on |
| `SITES_ADAPTER` | `s3` | `s3`, `node` or `mem` |
| `SITES_ROOT` | — | the directory, for `node` |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | — | required for `s3` |
| `S3_REGION` | `us-east-1` | |
| `S3_PREFIX` | none | a prefix inside the bucket under which the sites live |
| `SITES_CACHE_TTL_MS` | `60000` | resolution cache TTL; `0` disables it |
| `SITES_CACHE_MAX` | `10000` | resolution cache entries |

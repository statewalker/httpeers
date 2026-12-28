# @statewalker/httpeers-demos

## Used by the platform

The [PeerShare](https://github.com/statewalker/statewalker-platform/tree/main/apps/peershare) app of statewalker-platform shows what these pages show, as one product: through its [`org.statewalker.peershare`](https://github.com/statewalker/statewalker-platform/tree/main/fragments/org.statewalker.peershare) fragment the member's page is the hub of a mesh, invites Guests by link, and shares HTTP services on the member's machine, each opened in a session origin of its own. The [File sync](https://github.com/statewalker/statewalker-platform/tree/main/apps/file-sync) app reaches another machine's runtime over the mesh through [`system.peers`](https://github.com/statewalker/statewalker-platform/tree/main/fragments/system.peers) and the platform's edge ([`core.edge-peers`](https://github.com/statewalker/statewalker-platform/tree/main/packages/core.edge-peers)).

## What it is

The deployed demonstration of the httpeers libraries. Private: built and
published as sites, never to npm. Two **scenarios** are for visitors who have
never heard of httpeers; four **technical pages** are for developers.

| Scenario | Domains | What a visitor does |
|---|---|---|
| `photo` | photo.httpeers.net, photo-guest.httpeers.net | scans a code on the computer and sends it a photo from the phone |
| `album` | album.httpeers.net, album-guest.httpeers.net | opens an album or is invited to one, and adds photos and invites others either way; each photo is served from its owner's device |

The technical pages are four origins that form one mesh:

| Page | Domain | What it is |
|---|---|---|
| `hub` | hub.httpeers.net | creates the mesh in a browser tab and makes invitations: a link, and a QR code of it, to the page the guest needs; serves search and a small app at `/spa` |
| `images` | images.httpeers.net | a provider: serves a gallery to the mesh — stock photographs, plus any picture you choose or take |
| `app` | app.httpeers.net | a consumer: finds providers and calls them with a bare `fetch()`; opens a peer's app in a session origin of its own |
| `proxy` | proxy.httpeers.net | exposes an outside origin to the mesh |

## Layout

| Path | What it is |
|---|---|
| `src/<page>/index.html`, `src/<page>/main.ts` | one entry per page |
| `src/photo/`, `src/album/` | the scenarios, in React: `*-view.tsx` only draws what it is given, the file beside it holds the session |
| `src/ui/` | their shared parts: Tailwind theme, shadcn/ui primitives, the QR code, the connection pill |
| `vite.<page>.config.ts`, `vite.shared.ts` | one Vite build per page |
| `src/shared/` | the browser-tab hub runtime, search, the image gallery, the proxy upstream, `session-frame.ts`, `demo-spa.ts` |
| `public/reset.html` | the per-origin reset page |
| `scripts/` | `copy-assets.mjs` (run before every build), `deploy.mjs`, and the smokes |

## How to run it

1. Build the workspace packages the pages bundle: `pnpm turbo build` at the
   repository root.
2. `pnpm --filter @statewalker/httpeers-demos dev:hub` (or `dev:images`,
   `dev:app`, `dev:proxy`, `dev:photo`, `dev:album`) for one page, or
   `pnpm --filter @statewalker/httpeers-demos build` for all of them into
   `dist/<page>/`.
3. `pnpm --filter @statewalker/httpeers-demos join-smoke` — the check that
   matters: it serves the **built** pages from four local ports (four origins)
   and drives a real join over a real WebRTC circuit through
   `relay.httpeers.net`, which must be up. With `JOIN_SMOKE_RELAY_DOC=<file>` it
   uses a relay on this machine: the file is that relay's `RELAY_BOOTSTRAP_PATH`.

4. `pnpm --filter @statewalker/httpeers-demos scenario-smoke` — the same for the
   scenarios: a computer and a phone, then Anna, Ben and Carol, each in a browser
   profile of their own. `SCENARIO_SHOTS=<dir>` keeps a picture of every step.

To publish, from `apps/demos`:

1. `pnpm run build`
2. `node scripts/deploy.mjs --root <bucket-dir> --dry-run` — read it.
3. `node scripts/deploy.mjs --root <bucket-dir>`
4. `node scripts/live-smoke.mjs` — `join-smoke` against the real domains.

`<bucket-dir>` holds one directory per domain (`hub.httpeers.net/`, …). It is
typically an rclone FUSE mount of the sites bucket, so a write there is live at
once.

## Why it is the way it is

### Each page is its own build because each must be its own origin

A ServiceWorker's scope is an origin, and the edge that routes mesh calls is a
ServiceWorker. Four pages on one origin would share one worker and prove
nothing.

### The album is one app, for whoever opens it and whoever is invited

An invitation opens the same address and the same screen. Everybody in the album
adds photos, invites and removes. The page of the person who started it also runs
the hub; that is the only difference, and it is invisible until that page closes:
then nobody can join, be removed, or stay connected for long.

- Inviting and removing are requests to the hub (`src/album/door.ts`), allowed to
  every member by `albumRules()`. The starter's page sends the same ones.
- A browser shows one album at a time. Photos are stored per album, so joining
  one never shows the others what was added to another.
- `album-guest.` serves the same build. Only the "in a new window" link opens it:
  a browser keeps one identity per origin, so somebody trying it alone needs a
  second origin to be a second person. Here the two are `localhost` and
  `127.0.0.1`: open the dev server as `localhost`.

### The photo demo has two sides

The computer receives and the phone sends, so they are two screens, and every
link opens `photo-guest.` (`src/shared/scenario-link.ts`).

### A new domain is a new folder

`*.httpeers.net` is served from the bucket by folder name, behind a wildcard DNS
record and certificate. `deploy.mjs --create` makes the folders that are missing;
without it, a missing one stops the deploy before anything is written.

### Pages read the relay address at runtime

There is no per-site configuration. Pages read the relay's address from
`https://relay.httpeers.net/.well-known/httpeers-relay.json`, which the relay
writes and Caddy serves with `Access-Control-Allow-Origin: *`. The hub page is a
hub in a browser tab, so there is no `httpeers.json` either.

### An invitation is a link to the guest's page

The hub asks what the guest will do and links to `app`, `images` or `proxy`
(`src/shared/invitation-link.ts`). The QR code holds that link, so a phone's own
camera app opens the page, which joins at once. The invitation is in the
fragment (`#join=`), which the browser does not send to the site's host, and the
page drops it from its address once it has joined.

A hub on `localhost` does not know the other pages' ports. Give them in its
address, `?app=http://localhost:5174/&images=…&proxy=…`; without them it shows
the bare invitation to paste or scan. A deployed hub ignores these parameters.

### Every joining page shares one widget

`app`, `images` and `proxy` each mount the join widget from
`@statewalker/httpeers-join` into `#mesh-join`: paste or scan an invitation,
see the link to the hub (`Connected (direct)` or `Connected (relay)`),
Disconnect, Reconnect, and **Leave this mesh…**, which forgets this origin's
identity after a confirmation. The widget's **Invite someone** panel needs the
hub's admin API (`/hub/api/*`), which the browser-tab hub does not have, so it
stays hidden here. Each page's `render()` feeds the widget every `SessionState`;
the smokes fill `.hp-join-input` and press `.hp-join-submit`.

### A mesh app runs in its own origin

The hub serves a single-page app at `/spa` (`src/shared/demo-spa.ts`) and
advertises it as `kind: "app"`. The app page's **Open in a new session** button
opens it in a fresh `<random>.p.httpeers.net` origin
(`src/shared/session-frame.ts`):

1. `openSession` from `@statewalker/httpeers-session-shell/client` frames that
   origin's `relay.html` and hands it a `MessagePort`;
2. two services share that one port:
   - `/` is `pinnedPeer` from `httpeers-ghost`, holding the hub's peer id, so
     every request the app makes at its own root reaches **the hub and nothing
     else**;
   - `/peers/` is `createGateway` from `httpeers-member`, so the app can address
     **any peer this page can see** by naming it in the path;
3. an iframe shows `https://<random>.p.httpeers.net/`, and the session's worker
   answers `index.html`, `app.js` and a root-absolute `/api/hello` from the hub,
   over the mesh.

The page renders three calls into `#mesh-get`, `#mesh-post` and `#mesh-missing`:
`GET /peers/<peerId>/spa/api/hello`, `POST /peers/<peerId>/spa/api/echo` (its
body must arrive intact, including in Firefox, which has no
`Request.prototype.body`), and a `/peers/` path naming a non-member, which must
come back as a refusal rather than a hang.

A session is a different origin: its storage, cookies and worker are its own,
it cannot read the app page's DOM, and the iframe sandbox keeps it from
navigating the app page away. A same-origin iframe would let a hostile app read
the viewer's storage and identity key and rewrite its DOM. Every click opens a
new session, so opening the app twice shows two origins that share nothing.
An app in a session can reach any peer the app page can see; the boundary is
each **target** peer's own ingress policy (`docs/security-model.md` §6). The app
never sees the membership token — this page's edge attaches it after the
request has left the session.

### Two file inputs, because one input can only do half

The images page has two file inputs. `accept="image/*"` alone lets a phone offer
the camera *or* the photo library; adding `capture="environment"` goes straight
to the rear camera and removes the ability to pick an existing file. Neither
uses `getUserMedia`: a file input with `capture` gets the photograph with no
permission prompt, no video element and no camera left running in a background
tab. Nothing is re-encoded; a chosen picture reaches the mesh through the same
`{ info, bytes }` path as a fetched one. `join-smoke` and `live-smoke` hand the
picker a generated 123×45 PNG and assert that an image of exactly those
dimensions decodes in the consumer's gallery.

### The deploy script refuses more than it does

A write to the bucket is live immediately, hence `--dry-run`, and hence the
refusals: `deploy.mjs` creates a domain directory only with `--create`, never touches a domain outside its table (`img.` and
`test.httpeers.net` share the bucket), and never deletes outside `assets/`. It
does empty `assets/`, because those file names are content-hashed: a new bundle
never overwrites the old one, it accumulates beside it.

## What will surprise you

- **Pages bundle workspace packages from `dist/`.** The packages' `exports`
  have a `source` condition, but these Vite configs set no
  `resolve.conditions`. After changing a package, rebuild it (or
  `pnpm turbo build`) and check that the page's `index-<hash>.js` changed; an
  unchanged hash means the change is not in the bundle.
- **A returning visitor can be stuck on an old worker.** A ServiceWorker
  registration survives a reload, and `unregister()` does not evict the worker
  controlling the page. Every page links `/reset.html`, which unregisters all
  workers, deletes every IndexedDB database and clears local and session
  storage for that origin, then asks you to close the tab: only a fresh
  navigation is guaranteed to get the new worker.
- **`session-smoke` tests whatever is deployed.** It runs on the real domains
  and needs the hub and app pages, and the session shell (published separately
  by `apps/session-shell/scripts/deploy.mjs` to `p.httpeers.net`), published
  from the build you mean to test.
- **The QR camera button is hidden on an insecure origin**, where the browser
  has no camera API. The picture button stays.

## Reference

| Command (`pnpm --filter @statewalker/httpeers-demos …`) | What it does |
|---|---|
| `build` | every page into `dist/<page>/` |
| `build:hub`, `build:images`, `build:app`, `build:proxy`, `build:photo`, `build:album` | one page |
| `dev:hub`, `dev:images`, `dev:app`, `dev:proxy`, `dev:photo`, `dev:album` | Vite dev server for one page |
| `test`, `typecheck`, `lint:check` | Vitest, `tsc --noEmit`, Biome |
| `smoke` | one built page, headless |
| `scenario-smoke` | both scenarios with separate browsers, live relay |
| `join-smoke` | the four technical pages, built, on four local ports, live relay |
| `live-smoke` | the same against the real domains |
| `session-smoke` | hub + app on the real domains: a mesh app in two session origins, Chromium and Firefox |
| `deploy` | `scripts/deploy.mjs` (pass `--root <bucket-dir>` and `--dry-run` when running it directly) |

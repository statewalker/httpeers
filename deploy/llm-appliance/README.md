# The LLM appliance

A self-contained mesh hub with an LLM service: `hub` (this repo's `apps/hub`,
built locally), `litellm` (LiteLLM, proxying to whatever model you configure),
`postgres` (LiteLLM's own state — keys, spend, models added through its UI),
and `traefik` (the only way in from the host; basic auth on everything except
LiteLLM's own paths, which rely on LiteLLM's authentication).

Members reach the hub over the public httpeers mesh (WebRTC, or the
relay-circuit fallback when WebRTC is unavailable). On a Docker host behind a
home NAT the default bridge network makes the fallback the normal path (see
"Host networking" below); on the httpeers.net server, which has a public
address, members measured `direct` through the same bridge network. The
appliance itself needs outbound internet access (to `relay.httpeers.net`) but
publishes nothing except the admin door.

It runs in two places: on a workstation, built from source (the sections
below), and on the httpeers.net server, deployed by CI (see "On the
httpeers.net server").

## Prerequisites

- Docker with the Compose plugin (`docker compose version`).
- Outbound internet access from the Docker host (the hub fetches its relay
  document from `relay.httpeers.net` once at start and **exits 1 if it
  can't** — this is not optional).
- Nothing else already listening on the host port Traefik publishes — its
  only published port. That is `127.0.0.1:8080` by default and
  ``127.0.0.1:${APPLIANCE_DOOR_PORT}`` under `compose.local.yml`; see "The door's
  port" below before assuming 8080.

**The stale-`~/.docker/cli-plugins` trap.** If `docker compose version` prints something older than
2.24 (`bin/prepare.sh` refuses to run the local-models pipeline below that version — see "Local
models" below and "Host networking"'s `!reset`/compose.local.yml's `!override` merge tags, both new
in 2.24), don't conclude your Docker installation is too old before checking
`ls -la ~/.docker/cli-plugins/`: a leftover `docker-compose` binary there shadows a modern
system-installed plugin and reports its own (old) version, with nothing about the error suggesting
a shadowing plugin rather than a real upgrade need. This reproduced on this project's own
workstation (`docker compose version` reported `v2.3.3` while the system plugin was `v2.35.1`) and
cost a day and a wrong design decision before it was found. Remove or update the stale plugin, then
re-check.

## Setup

```sh
cd deploy/llm-appliance
cp .env.example .env
chmod 600 .env
```

### Secrets

Fill in `.env` (never commit it — it's gitignored, along with `data/`):

```sh
# LiteLLM's master key and its at-rest encryption key for stored credentials.
LITELLM_MASTER_KEY="sk-$(openssl rand -hex 32)"
LITELLM_SALT_KEY="sk-$(openssl rand -hex 32)"

# Postgres's password for the "litellm" user (compose.yml sets the user and
# database name; only the password is a secret).
POSTGRES_PASSWORD="$(openssl rand -hex 20)"

# LiteLLM's own dashboard login — separate from Traefik's basic auth below.
UI_USERNAME=admin
UI_PASSWORD="$(openssl rand -hex 12)"

# Traefik's basic auth: ADMIN_USER/ADMIN_PASSWORD are the plaintext pair a
# human (or scripts/health.sh) authenticates with; ADMIN_HTPASSWD is the
# htpasswd HASH of that same pair, which is what Traefik is actually
# configured with. Generate both together:
ADMIN_USER=admin
ADMIN_PASSWORD="$(openssl rand -hex 12)"
# If `htpasswd` isn't installed locally:
ADMIN_HTPASSWD="$(docker run --rm httpd:2.4-alpine htpasswd -nbB "$ADMIN_USER" "$ADMIN_PASSWORD")"

# The secret Traefik presents to the hub's local door (see "The admin door").
# Letters, digits, "_" and "-" only: Traefik's start script writes it into its
# config and refuses anything else.
HUB_DOOR_SECRET="$(openssl rand -hex 32)"
```

Every secret is required: `compose.yml` uses ``${VAR:?}`` for each, so
`docker compose up` refuses to start with one unset or empty.

Write each generated value into `.env` by hand (or script it — the snippet
above is shell, not a file to source).

**`ADMIN_HTPASSWD` needs single quotes in `.env`.** A bcrypt hash is full of
literal `$` characters (`admin:$2y$05$...`), and both `.env` files and
`env_file:` entries go through the same ``${VAR}``-style interpolation
docker compose applies to the compose file itself — an *unquoted* `$2y$05$...`
gets read as a string of variable references (`$2`, `y`, `$05`, ...), all
undefined, and silently collapsed to nothing (VERIFIED: this reproduces with
the actual value, both via the default `.env` and via `env_file:`). Wrapping
the value in **single quotes** in `.env` (`ADMIN_HTPASSWD='admin:$2y$...'`)
stops that — `docker compose config`'s own display of the resulting service
still *shows* `$$`-doubled dollar signs, but that is only `config`'s own
round-trip-safe re-serialization; the value the container actually receives
was confirmed byte-for-byte correct (`docker compose run --rm traefik sh -c
'echo $ADMIN_HTPASSWD'` prints the untouched hash).

### The admin door

Traefik on `127.0.0.1:8080` is the only way in to the hub's local door. It
has two routers (`traefik/dynamic.yml`):

- **`litellm`** — `/peers/<hubPeerId>/llm/*`, **no basic auth**. LiteLLM's own
  authentication is the only gate: the dashboard's `UI_USERNAME` /
  `UI_PASSWORD` login, and a virtual key or the master key on its API. The
  hub's passthrough never adds a credential (`passthrough.ts`).
- **`admin`** — everything else, **behind basic auth**: the admin UI,
  `/hub/api/*`, and **`/peers/<hubPeerId>/llm/keys`**. That last one is the
  hub's own route, not LiteLLM's: it mints a key with the master key and
  checks no caller itself, so without basic auth anything able to reach
  `127.0.0.1:8080` could mint keys. Traefik cleans the path first (`./`,
  `../`, `%2e`, `%6b`, `//`), so those spellings land on `admin` too. Not publishing the hub's port is **not** enough by itself: a
Linux host routes to container bridge IPs, so every local process could
otherwise reach `http://<hub-container-ip>:8787` unauthenticated, and a web
page could through DNS rebinding. So the door checks every request:

1. **`x-hub-door-secret`** must equal `HUB_DOOR_SECRET`, or **401**. Traefik
   adds it on both routers, after basic auth on `admin` (the `door-secret` middleware, generated at
   Traefik's start from `.env`), replacing any value a client sent. The hub
   refuses to start without the secret.
2. **`Host`** must be in `HUB_DOOR_ALLOWED_HOSTS` (default
   `127.0.0.1:8080,localhost:8080` — Traefik passes the client's Host
   through), or **421**. If you publish Traefik elsewhere, change both.
3. A **non-GET/HEAD** request with an `Origin` must come from
   `http://<an allowed host>`, or **403**.

`scripts/health.sh` checks the last point from the outside: a direct request
to the hub container's own address must be refused.

#### The door's port

**Every URL in this file is written as `127.0.0.1:8080`, which is the default and not always the
truth.** `compose.yml` publishes a fixed `127.0.0.1:8080`, but `compose.local.yml` replaces that
with ``127.0.0.1:${APPLIANCE_DOOR_PORT:-8080}`` (an `!override`, see that file), and `bin/prepare.sh`
keeps whatever `APPLIANCE_DOOR_PORT` `.env` already had rather than re-deriving it. So a
locally-prepared appliance is frequently *not* on 8080 — the one on this project's own workstation
runs on 8081. Check before pasting any URL below:

```sh
grep -E '^APPLIANCE_DOOR_PORT=' .env      # or, from the outside:
docker compose port traefik 8080
```

**Two settings must agree.** Traefik passes the browser's `Host` header through untouched, and the
door answers **421** to any `Host` not in `HUB_DOOR_ALLOWED_HOSTS`. Change that variable in the
same `.env` whenever you change the port:

```sh
APPLIANCE_DOOR_PORT=8081
HUB_DOOR_ALLOWED_HOSTS=127.0.0.1:8081,localhost:8081
```

A 421 with a correct password is this mismatch, not a credentials problem. The same trap catches an
SSH tunnel opened on a different local port than the server's door — see "The admin UI" under "On
the httpeers.net server".

### Bring it up

```sh
docker compose up -d --build
# or, for the local smoke test (a fake OpenAI upstream registered as model "fake"):
docker compose -f compose.yml -f compose.test.yml up -d --build
./scripts/health.sh
```

The first start takes a minute or two (the hub image builds; LiteLLM waits
for the hub's identity before it starts; Postgres and LiteLLM's own
`start_period`s add a little more). `docker compose ps` shows every
long-running service `healthy` once it's ready.

## Using it

- **Admin UI**: `http://127.0.0.1:8080/` (basic auth: `ADMIN_USER` /
  `ADMIN_PASSWORD`). Shows the mesh id and relay addresses, mints
  invitations (with a QR code), lists members — each with the link the hub
  currently has to it (`direct`, `relay`, or not connected) — with revoke, and
  links to the LiteLLM dashboard.
- **LiteLLM dashboard**: `http://127.0.0.1:8080/peers/<hubPeerId>/llm/ui/`
  (with the trailing slash, and **not** `.../ui/login/` — see "The dashboard's
  entry point" below), no basic auth: log in
  with LiteLLM's own `UI_USERNAME` / `UI_PASSWORD`. `<hubPeerId>` is in `./data/hub/hub.env` and
  on the admin UI's own page. Opening `http://127.0.0.1:8080/ui` works too: the
  door redirects it here.
- **Adding a real model**: in the LiteLLM dashboard, "Add Model" — pick a
  provider, paste its API key, save. To serve a model from an endpoint
  **already running on this host** (Ollama, LM Studio, `llama-server`, vLLM),
  see "An LLM API already running on this host" — it needs one networking
  change first. It's stored in Postgres
  (`STORE_MODEL_IN_DB=True`), so it survives a restart. Members then see it
  in `GET /peers/<id>/llm/v1/models` (their key needs no reconfiguration).

### Inviting

**An invitation is a blob, not a link.** `POST /hub/api/invitations
{"roles":["member"]}` returns `{ id, expiresAt, blob, link }`. `blob` is a
credential for joining this mesh — whoever holds it can redeem it, however
it travels: pasted as text, scanned from a QR code, or read out of a
`?join=` URL. It is not tied to the chat app, or to any one application:
`readJoinInputFromText` (`packages/httpeers-member/src/join-blob.ts`)
accepts a bare `eyJ…` blob, a bare invitation id, or a whole join URL
interchangeably, and needed no change to do it — that acceptance is already
how the join form works.

`link` is one convenience way to *use* the blob: `HUB_JOIN_PAGE_URL` with the
blob attached as `?join=` — the same URL whether the invitation was minted
through the admin door, `bin/invite.sh`, or the mesh page's own invite panel
(below), because all three call the same `createInvitation`. Changing
`HUB_JOIN_PAGE_URL` only changes which page that link opens — it has no
bearing on what the blob is or what can redeem it.

Once a client has joined with the blob, it does not need to be told what
services this hub offers — it **discovers** them from the hub's own
advertisements and OpenAPI document. `apps/llm-chat/src/mesh/discover.ts`
is the chat app doing exactly that: the LLM service's base URL, its API key
header and its dashboard URL all come from `GET
/peers/<hubPeerId>/llm/openapi.json` (`servers[0].url`,
`components.securitySchemes.llmKey.name`, an `x-httpeers-entry` extension),
nothing is hard-coded. So an invitation is good for whatever the hub
advertises, not just the chat — a shell, or an application not written yet,
redeems the same blob the same way.

Four ways to mint one:

- **The command line**: `./bin/invite.sh --roles member --ttl-days 7`, run
  from `deploy/llm-appliance` with the appliance already up. Writes
  `invites/<date>-<roles>/`:
  - `blob.txt` — the blob alone, no trailing newline, **the primary
    artifact**;
  - `blob.png` — a QR code of that same blob (never of the link), rendered
    and then decoded back through `packages/httpeers-qr` before the script
    exits, so a code that would not scan is a failure, not a surprise;
  - `link.txt` — the convenience link, labelled as one way to use the blob
    above it.

  Runs Node inside a stock `node:22-alpine` with this repo bind-mounted, the
  same pattern `bin/prepare.sh` uses, so the operator needs only Docker and
  a clone. Unlike `bin/prepare.sh` (stdlib only), its **first** run needs
  outbound registry access — it installs `packages/httpeers-qr`'s own
  `qrcode-generator`/`jsqr` at the versions that package's `package.json`
  declares, then caches them for every run after. **That cache check is
  presence-only** (`bin/qr-deps.ts` checks whether `node_modules/<pkg>`
  exists, not whether its installed version still satisfies
  `packages/httpeers-qr/package.json`'s current declared range): if that
  range is bumped later without clearing `node_modules`, this script keeps
  silently serving the older cached copy. Delete `node_modules/jsqr` and
  `node_modules/qrcode-generator` (or the whole `node_modules/`) to force a
  fresh install. `invites/` is gitignored: nothing minted here is ever
  committed.
- **The admin UI**: mint an invitation (with a QR code of the blob) and
  send its link, or the blob itself, to the new member.
- **The door directly**: `POST /hub/api/invitations {"roles":["member"]}`
  (see the curl example under "On the httpeers.net server").
- **From the mesh page**: an admin on `mesh.html` opens the "Mesh" menu,
  then **Invite someone**. They pick Member or Admin and an expiry (1 hour,
  1 day or 7 days), then share the link, show its QR code, or copy it.
  Pending invitations are listed there too. It is the same
  `POST /hub/api/invitations`, made over the mesh with the admin's own
  token, so it needs no tunnel. An **admin** invitation hands over full
  control (inviting, revoking, keys), and the page warns before making one.
  Members never see the section. The widget's README has the details
  (`packages/httpeers-join`, "Invite").

However it was minted, a member **cannot mint a LiteLLM key** (the hub
answers 403); an admin gives them one — see "LLM keys" below.

## LLM keys

**Only admins mint keys.** Four ways, all equivalent for LiteLLM:

- **The mesh page as an admin, for yourself**: join `mesh.html` with an
  `admin` invitation and press "Request a key". It mints a key with alias
  `mesh-chat-<timestamp>` that **expires after 30 days** and has no budget.
- **The mesh page as an admin, for a member**: in the chat's header, press
  **Key for a member**, type who it is for, and press **Create key**. The key
  (alias `mesh-chat-<name>-<timestamp>`, 30 days, no budget) is shown once:
  **Copy** or **Share** sends a message carrying the key and the `mesh.html`
  address to paste it into. Closing the dialog drops it; nothing stores it.
- **The door**: `POST /peers/<hubPeerId>/llm/keys` through Traefik. The hub
  adds the master key itself and forwards only `key_alias`, `user_id`,
  `models`, `max_budget`, `budget_duration`, `duration`, `tpm_limit`,
  `rpm_limit` and `metadata`:

  ```sh
  curl -u "$ADMIN_USER:$ADMIN_PASSWORD" -H 'content-type: application/json' \
    -d '{"key_alias":"alice","duration":"30d","max_budget":5,"budget_duration":"30d","rpm_limit":30}' \
    "http://127.0.0.1:8080/peers/$HUB_PEER_ID/llm/keys"
  ```

- **LiteLLM's dashboard** ("Virtual Keys" → "Create New Key").

**Issue one key per member, with limits** (`max_budget`, `rpm_limit`,
`duration`), so one member's use is visible and bounded, and one key can be
revoked without touching the others. The member pastes it into the chat
page's Key step.

**Removing a member from the mesh does NOT revoke their LiteLLM key.**
`DELETE /hub/api/members/<peerId>` (or "Revoke" in the admin UI) takes away
their mesh access, so they can no longer reach this hub's LLM service — but
the key itself stays valid in LiteLLM, and anyone holding it who can reach
the service (another member it was shared with) can still use it. Revoke the
key in LiteLLM too: in the dashboard, or through the door with the master key:

```sh
curl -u "$ADMIN_USER:$ADMIN_PASSWORD" \
  -H "x-litellm-api-key: Bearer $LITELLM_MASTER_KEY" -H 'content-type: application/json' \
  -d '{"key_aliases":["alice"]}' \
  "http://127.0.0.1:8080/peers/$HUB_PEER_ID/llm/key/delete"
```

(The master key goes in `x-litellm-api-key`, not `Authorization` —
`litellm/config.yaml` points LiteLLM at that header.)

### The dashboard's entry point

**Link to `<base>/peers/<hubPeerId>/llm/ui/`. Never to `.../llm/ui/login/`.**

LiteLLM's dashboard is a Next.js app exported as static files and served
behind `SERVER_ROOT_PATH=/peers/<hubPeerId>/llm`
(`litellm-entrypoint.sh`). `SERVER_ROOT_PATH` rewrites the exported bundle's
**asset** paths, and the hub's passthrough rewrites LiteLLM's **server-side**
redirects back onto the mesh path (`apps/hub/src/services/llm/rewrite.ts`).
Neither reaches the app's **client-side router**, which still believes it is
mounted at the origin root.

That only bites on one page. Measured 2026-09-20 in one browser, at one URL,
with LiteLLM's `token` cookie as the only difference:

| Entry | No `token` cookie | With a `token` cookie |
| --- | --- | --- |
| `…/llm/ui/login/` | stays on the login page | **router navigates to `/ui` at the origin root** — off the mesh path |
| `…/llm/ui/` | login page, prefixed absolute `?redirect_to=…` | straight to the dashboard at `…/llm/ui/` |

So an admin who had ever logged in was thrown to the origin root and got a
404 — on the local door and, identically, over the mesh
(`llm-chat.httpeers.net`), which is how we know it is the dashboard's doing
and not the mesh edge's. `…/llm/ui/` never escapes, in either cookie state.

Every link the appliance ships now points at `…/llm/ui/`: the hub's admin UI
(`apps/hub/ui/main.ts`), the service's OpenAPI document
(`x-httpeers-entry` in `apps/hub/src/services/llm/openapi.ts`, which is what
the mesh chat page reads), and the e2e run.

**The door also rescues a browser that escapes anyway.** A `GET`/`HEAD` of
`/ui` or `/ui/...` at the door's root — an old bookmark, a stale tab, a route
nobody has measured — answers `307` to `/peers/<hubPeerId>/llm/ui/...`, query
string kept (`rescueDashboardPath` in `apps/hub/src/local-door.ts`). The door
serves exactly one hub, so the target is unambiguous. It is deliberately
narrow: nothing under `/peers/` is ever redirected (so it cannot loop), only
`/ui` and `/ui/...` match (never `/ui.txt` or other data fetches — those are
issued by an already-rescued page and reach the root only if something is
wrong), and it sits behind the door's usual gate, so it is reached through
Traefik's basic auth like any other root path.

The **mesh** origin (`llm-chat.httpeers.net`) gets no such rescue, and cannot:
it is a static bucket plus the page's ServiceWorker, with no server-side
logic. Measured — `https://llm-chat.httpeers.net/assets/` answers 404, so the
static server resolves a directory index at the site root only, and it serves
no extensionless URL, which is exactly the shape (`/ui`) an escape lands on.
The link on `mesh.html` points at `…/llm/ui/`, which does not escape; that is
the whole defence there.

### Known risk: the dashboard on an app origin

LiteLLM's dashboard over the mesh (`https://<app origin>/peers/<id>/llm/ui/`)
runs **in that app's origin**: it shares the origin's storage (localStorage,
IndexedDB, cookies) and so the mesh identity that page holds, and the
dashboard's scripts could read or use them — as could any other page served
on that origin. Admins should open the dashboard from a **dedicated origin**
(one that hosts nothing else and holds no identity worth protecting) or from
the local door, `http://127.0.0.1:8080/peers/<hubPeerId>/llm/ui/`.

## Testing it with the published chat

The appliance's own acceptance test, done by hand: an invitation minted here, redeemed on
`https://llm-chat.httpeers.net/mesh.html`, and a reply streamed back from a model on this machine.
Nothing is installed on the client side and no port is opened — the page reaches this hub over the
public mesh.

1. **Check the stack is actually serving.** `./scripts/health.sh` goes through Traefik and exercises
   the door; `docker compose ps` should show every long-running service `healthy`. A `healthy` hub
   also means the relay still holds its reservation — that is what its healthcheck asks (see "When
   the relay reservation is lost"), so a hub that reads healthy is a hub members can reach.

2. **Mint an admin invitation.** An `admin` can mint its own LLM key from the page, which is what
   makes this a one-person test; a `member` cannot, and would need an admin to hand it one.

   ```sh
   ./bin/invite.sh --roles admin --ttl-days 1
   ```

   It writes `invites/<date>-admin/`: `blob.txt` (the credential itself), `blob.png` (a QR code of
   the blob, decoded back before the script exits) and `link.txt`. Minting from the admin UI or
   `POST /hub/api/invitations` is equivalent — all three call the same `createInvitation`.

3. **Open `link.txt`.** It is `HUB_JOIN_PAGE_URL` with the blob attached as `?join=`, so with the
   default it is already the published page:
   `https://llm-chat.httpeers.net/mesh.html?join=<blob>`. The page redeems the blob, joins the
   mesh, and then **discovers** the LLM service from the hub's own advertisement and
   `GET /peers/<hubPeerId>/llm/openapi.json` — base URL, key header and dashboard link all come
   from there, nothing about this appliance is compiled into the page.

4. **Expect `Connected (relay)` on a workstation.** With the default bridge network on a host
   behind NAT, the relay circuit is the normal, correct path, not a fault — the hub's WebRTC
   candidates are container addresses no remote peer can use ("Host networking" explains why).
   `direct` is what the httpeers.net server measures, because it has a public address. Either way
   the chat works; the difference is one hop.

5. **Press "Request a key"** in the page header. As an admin this mints a LiteLLM key through the
   mesh (alias `mesh-chat-<timestamp>`, 30 days, no budget) and fills it in. "Key for a member"
   beside it mints one *for someone else* and shows it once.

6. **Pick a model and send a message.** The model list is `GET /peers/<hubPeerId>/llm/v1/models` —
   whatever LiteLLM is configured with, so `qwen2.5-*-instruct` after `bin/prepare.sh`, or your own
   models (see "An LLM API already running on this host"). The reply streams; if it arrives as one
   block after a pause, the call was not streaming, and anything slower than 30 s that way gets a
   502 at the mesh edge.

**Both halves of the test are real.** The page, the relay and the domains are the production ones;
only the hub and the model are local. So a failure here is a real failure of the deployed chat
against a real appliance — and a pass says nothing about **NAT traversal**, because your browser
and the hub are on the same machine. `e2e/REMOTE-CHECK.md` is the procedure that measures that, by
hand, from a phone or a second network.

**The automated version of exactly these steps** is `e2e/e2e.mjs`, driving a real browser against
the same domains:

```sh
# from the httpeers repository root, appliance already up
E2E_ARTIFACTS=/tmp/llm-e2e node deploy/llm-appliance/e2e/e2e.mjs --local
```

It prints `PASS`/`FAIL`/`SKIP` per step and never prints a credential. Read `e2e/README.md` first
for its prerequisites (a Playwright install resolvable from `apps/llm-chat`, a matching Playwright
Docker image, a free `127.0.0.1:3100`) and for what it leaves behind: **each run adds members to
the hub and does not clean them up**, so snapshot `GET /hub/api/members` before a run against
anything you care about, and revoke the leftovers afterwards.

## Local models (no cloud)

This section is for letting the appliance **download and run** models itself. If you already have
an OpenAI-compatible server running on this machine, point LiteLLM at it instead — "An LLM API
already running on this host", below.

`bin/prepare.sh` probes this host (CPU cores, RAM, GPU/driver signals — never interpreting any of
it itself, see the script's own header), hands the probe to `apps/appliance-prepare` running inside
a stock `node:22-alpine` with this repo bind-mounted (the same pattern `bin/invite.sh` uses, so the
operator needs only Docker and a clone — no host Node/pnpm install), picks a llama.cpp backend and
a model tier, downloads the models, and writes `compose.models.yml` (one always-resident
`llama-server` container per model) — the default, three-file bring-up it prints at the end:

```sh
./bin/prepare.sh
docker compose -f compose.yml -f compose.local.yml -f compose.models.yml up -d --wait
```

**Or, in one step: `./bin/start.sh`.** It runs `prepare.sh` if this directory was never prepared
(`--prepare [flags]` re-runs it, passing the flags on), brings up the same three-file stack, and
then verifies it: `scripts/health.sh`, `scripts/verify-backend.sh` on a GPU backend, and one short
chat per local model through Traefik (with the master key, so no virtual key is left behind). It is
safe to re-run, and it is the quickest fix when a service was stopped by hand:
`restart: unless-stopped` never restarts a container that was stopped on purpose.

**After bring-up, when the selected backend is a GPU one (`intel`, `vulkan`, `cuda`, `musa`), run
`./scripts/verify-backend.sh`.** `docker compose config`/`ps` only prove the backend was
*requested*; only the running container's own log says whether it actually initialised a GPU
device or silently fell back to `cpu` — see `BACKENDS.md` for why that gap is real, not
hypothetical. The script reads `.env` for the selected backend and checks whichever services are
actually running, so it works unchanged against both the default three-file bring-up above and the
`--llamaswap` alternative below.

**What it writes, every run:** `probe.json` (this host's raw probe — CPU/RAM/GPU/driver signals,
nothing interpreted yet), `compose.models.yml`, `litellm/config.local.yaml` (the local model list,
plus OpenRouter's models when `OPENROUTER_API_KEY` is set — cloud models are additive, never
required), `prepare-report.json` (backend, tier, models and every file written, for the record),
`models/manifest.lock.json` (skipped only under `--skip-download`), and `.env`. None of these are
committed (`.gitignore`).

**What it never overwrites:** an `.env` secret already present (`LITELLM_MASTER_KEY`,
`LITELLM_SALT_KEY`, `POSTGRES_PASSWORD`, `UI_USERNAME`/`UI_PASSWORD`, `ADMIN_USER`/`ADMIN_PASSWORD`,
`HUB_DOOR_SECRET`) is kept verbatim across runs, because re-running prepare to pick up a new tier or
backend must not rotate a secret Postgres or Traefik already has baked in
(`apps/appliance-prepare/src/env.ts`). A model file already on disk whose size still matches its
lock entry is not re-downloaded. `APPLIANCE_MODELS_DIR` and `APPLIANCE_DOOR_PORT`, once set in
`.env`, are read back and kept as the operator's own choice — they are never re-derived from the
probe.

**Flags** (all optional; a bare `./bin/prepare.sh` probes, picks and downloads):

| Flag | Effect |
| --- | --- |
| `--rotate-secrets` | Regenerate every secret above, even if `.env` already has one. Breaks Postgres's existing password against its already-initialized volume — only use this against a fresh `./data/postgres`, or clear it first. |
| `--backend <cpu\|intel\|vulkan\|cuda\|musa>` | Pin the backend instead of letting the probe choose. See `BACKENDS.md` for which of these have actually run. |
| `--tier <small\|medium\|large>` | Pin the model tier instead of letting the probe's usable-memory check choose. |
| `--models <path>` | Read the model manifest from somewhere other than this directory's `models.json`. |
| `--skip-download` | Skip fetching model bytes; still writes every other generated file, reusing the previous lock entry for models already downloaded. |
| `--llamaswap` | Write `llamaswap/config.yaml` and route local models at a single swapping service instead of one resident `llama-server` each — see "llama-swap alternative" below. |
| `--probe-only` | Probe and print the backend/tier choice; write only `probe.json` — no version gate, no download, nothing else written. |

**Pin `--backend`/`--tier` explicitly when reproducing a specific measured configuration.** A bare
`./bin/prepare.sh` re-probes the host from scratch and can pick a different backend or tier than
whatever is currently running — `BENCHMARK.md`'s "Producing this state" section hit exactly this on
this machine (31 GiB of RAM put it in the `medium` tier, picking a different, not-yet-downloaded
model pair).

### Cost

Local models cost nothing per token: whatever `bin/prepare.sh` downloaded runs entirely on this
host, with no API key and no metered usage. The appliance needs no cloud credential at all unless
`OPENROUTER_API_KEY` is set in `.env`, in which case `litellm/config.local.yaml` also lists
OpenRouter's models alongside the local ones — cloud models are opt-in, never required to bring the
appliance up.

### llama-swap alternative (four files)

`bin/prepare.sh --llamaswap` instead writes `llamaswap/config.yaml` and re-points every local
model's `api_base` in `litellm/config.local.yaml` at a single `llamaswap` service
(`http://llamaswap:8080/v1`) — `compose.llamaswap.yml` runs one
`ghcr.io/mostlygeek/llama-swap` container that holds **at most one model resident at a time**,
swapping on demand, instead of N always-resident `llama-server` containers. LiteLLM is completely
unaffected in shape: it still mints and revokes every member's key exactly as before, llama-swap
never sees one.

```sh
./bin/prepare.sh --llamaswap                      # add --backend/--tier to pin them explicitly
docker compose -f compose.yml -f compose.local.yml -f compose.models.yml \
  -f compose.llamaswap.yml up -d --wait hub postgres litellm traefik llamaswap
```

`compose.models.yml` stays in the `-f` list (`bin/prepare.sh` always writes it) but is never
started: naming exactly `hub postgres litellm traefik llamaswap` on the `up` command is what keeps
its `llamacpp-<id>` services from starting alongside `llamaswap` and doubling the resident-model
count this overlay exists to avoid.

**`compose.llamaswap.yml` mounts `/dev/dri` unconditionally**, which suits the `intel`/`vulkan`
backends it was measured on (see `BACKENDS.md`) but is wrong for a `cuda` or `musa` host: there,
`docker compose up` will fail at container create over that device node, not degrade — see the
DEVICES block in `compose.llamaswap.yml` for how to adjust it for those backends.

**This is a documented alternative, not the recommended default** — see `BENCHMARK.md` for the
measured memory/latency trade (same machine, same models, same backend) and the reasoning behind
that recommendation. See `BACKENDS.md` for the backend table: which llama.cpp backend actually ran
real inference on real hardware (`cpu`, `intel`, `vulkan`) and which two only ever rendered
`docker compose config` output and were never executed at all (`cuda`, `musa` — no NVIDIA or Moore
Threads hardware has ever been available to this project; BACKENDS.md also explains why their
device-mount guesses should be read as *likely* wrong, not merely unverified).

## An LLM API already running on this host

`bin/prepare.sh` downloads models and runs them in containers it writes itself. If you **already**
have an OpenAI-compatible endpoint on this machine — Ollama, LM Studio, a hand-started
`llama-server`, vLLM — the appliance can serve that instead, and nothing else about it changes:
LiteLLM still mints and meters every member's key, the hub still passes requests through, and the
chat still discovers the models. You are only telling LiteLLM a different `api_base`.

### The obstacle: containers cannot reach a loopback-bound host service

Most of these tools bind `127.0.0.1` by default, and `127.0.0.1` inside a container is the
container. MEASURED 2026-09-22, from the running `litellm` container against this host's Ollama
(`ss` confirms it listening on `127.0.0.1:11434` only):

| Address tried from the container | Result |
| --- | --- |
| `http://172.17.0.1:11434` (default bridge gateway) | connection refused |
| `http://172.27.0.1:11434` (this appliance network's gateway) | connection refused |
| `http://host.docker.internal:11434` | `Name or service not known` — the alias does not exist unless a service asks for it |

The refusals are the host kernel rejecting a connection to a loopback-only socket; they are not a
Docker or firewall problem, and no `api_base` spelling fixes them. **Both halves have to change:
the endpoint must listen on an address containers can route to, and LiteLLM must be given that
address.**

### 1. Make the endpoint listen beyond loopback

For Ollama under systemd:

```sh
sudo systemctl edit ollama       # add these two lines:
#   [Service]
#   Environment="OLLAMA_HOST=0.0.0.0:11434"
sudo systemctl restart ollama
ss -ltn 'sport = :11434'         # must now show 0.0.0.0:11434, not 127.0.0.1:11434
```

LM Studio has "Serve on Local Network" in its server tab; `llama-server` takes `--host 0.0.0.0`;
vLLM takes `--host 0.0.0.0`.

**`0.0.0.0` means your LAN can reach it too**, unauthenticated — these servers have no
`LITELLM_MASTER_KEY` equivalent, and the appliance's own gates (Traefik's basic auth, the door
secret, LiteLLM's virtual keys) sit *in front of* LiteLLM, not in front of this. Binding to the
appliance network's gateway address alone (`OLLAMA_HOST=172.27.0.1:11434`) narrows it to
containers on that network — but then `host.docker.internal` no longer reaches it (see below), so
use the gateway address in `api_base` if you do this.

### 2. Which address to give LiteLLM

**Prefer this appliance network's gateway.** Read it — the subnet is assigned by Docker and differs
per machine and per project:

```sh
docker inspect "$(docker compose ps -q litellm)" \
  --format '{{range .NetworkSettings.Networks}}{{.Gateway}}{{end}}'
# on this workstation: 172.27.0.1
```

`host.docker.internal` also works, with a caveat worth knowing. MEASURED 2026-09-22, from a
container **on the appliance network** started with `--add-host host.docker.internal:host-gateway`,
against a host process bound to `0.0.0.0`: the alias resolved to **`172.17.0.1`** — the *default*
bridge gateway, **not** this network's `172.27.0.1` — and the request succeeded anyway, because a
process on `0.0.0.0` answers on every host address. So `host-gateway` is portable across platforms
(it is the only option on Docker Desktop, where there is no reachable gateway IP) but it is not
"this network's gateway", and it fails against an endpoint bound to one specific interface. It also
needs a compose change, which the gateway IP does not:

```yaml
# compose.override.yml
services:
  litellm:
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

### 3. Register the model

**Through the dashboard is the better path here** — `http://127.0.0.1:8080/peers/<hubPeerId>/llm/ui/`
(your door port; log in with `UI_USERNAME`/`UI_PASSWORD`) → **Add Model**:

| Field | Value |
| --- | --- |
| Provider | OpenAI-Compatible Endpoint |
| LiteLLM Model Name | `openai/llama3.2:3b` — the `openai/` prefix is what selects the protocol |
| Public Model Name | `llama3.2:3b` — what members see in the chat's model list |
| API Base | `http://172.27.0.1:11434/v1` — **with `/v1`** |
| API Key | any non-empty placeholder; these servers ignore it, LiteLLM requires the field |

`STORE_MODEL_IN_DB=True`, so this lands in Postgres: it survives restarts, needs no file edit and
no container recreation, and members see it in `GET /peers/<id>/llm/v1/models` immediately with no
change on their side.

**Why not `litellm/config.local.yaml`?** Because `bin/prepare.sh` regenerates that file from
scratch on every run ("GENERATED — do not edit by hand"), so a model added there is lost the next
time you re-tier or change backend. Add it to `litellm/config.yaml` instead if you want it in
version-controlled configuration, and bring the stack up without `compose.local.yml`.

### 4. Verify, before opening the chat

```sh
# the host endpoint itself, in the shape LiteLLM will use
curl -s http://127.0.0.1:11434/v1/models | head -c 200

# the same endpoint AS THE CONTAINER SEES IT — this is the step that catches the loopback trap
docker compose exec litellm python3 -c \
  "import urllib.request;print(urllib.request.urlopen('http://172.27.0.1:11434/v1/models',timeout=3).status)"

# and through the whole appliance, door -> hub -> LiteLLM
curl -s -u "$ADMIN_USER:$ADMIN_PASSWORD" -H "x-litellm-api-key: Bearer $LITELLM_MASTER_KEY" \
  "http://127.0.0.1:8080/peers/$HUB_PEER_ID/llm/v1/models"
```

A model that answers the second command but not the third is a LiteLLM registration problem; one
that fails the second is still the networking of step 1.

**Cloud and local models coexist.** LiteLLM's model list is additive — host models, models added
through the dashboard, and `OPENROUTER_API_KEY`'s catalogue all appear together, and a member's key
works against all of them unless you restrict it with `models` when minting it.

## Host networking (EXPERIMENTAL, Linux only)

**EXPERIMENTAL.** Brought up on Compose 2.35.1 (2026-09-22), alone and with
`compose.test.yml`: every service healthy, `scripts/health.sh` ALL PASS, a
streamed chat through Traefik. Whether members then get `direct` links was not
measured.


By default the hub is bridge-networked, so members without a working WebRTC
path always fall back to the relay circuit — this works everywhere but adds
a hop. `compose.host.yml` puts the hub (and Traefik, so it can still reach
the hub's local door) on `network_mode: host` for direct WebRTC:

```sh
docker compose -f compose.yml -f compose.host.yml up -d --build
```

**Warning: do not run this on Compose < 2.24 (no `!reset` support).**
VERIFIED against this task's actual installed Compose (v2.3.3): `docker
compose -f compose.yml -f compose.host.yml config` renders without error,
but the base file's `networks:`/`ports:` entries are still silently merged
in alongside `network_mode: host` (`!reset` is a no-op on that version) —
`docker compose up` refuses that combination outright. If your Compose is
older and doesn't support `!reset`, hand-edit `compose.yml` to drop the
`networks:`/`ports:` lines from the `hub` and `traefik` services before
layering `compose.host.yml` on top, or upgrade Compose.

This needs **Compose >= 2.24** (the `!reset`/`!override` merge tags). Bring
the bridge stack down first — both publish the same door port. With
`compose.test.yml`, `register-model` registers "fake" straight with LiteLLM
(the hub is off the bridge network, so it cannot reach the door); the
passthrough is still covered by `health.sh` through Traefik.

In this variant the door listens on the host's `127.0.0.1:8787`, gated exactly
as above (door secret, Host allowlist, Origin). **LiteLLM is not published on
the host**: the host-networked hub reaches it at a fixed bridge address
(`LITELLM_BRIDGE_IP`, default `172.31.87.40`, on `APPLIANCE_SUBNET`, default
`172.31.87.0/24` — pick one that does not collide with your networks). As in
the default variant, local processes can route to that bridge address; LiteLLM's
own authentication (master key, virtual keys, dashboard login) is what guards
it.

## On the httpeers.net server

The same appliance runs on the httpeers.net host (`163.172.46.87`, see the server runbook in
the notes), beside, but separate from, the relay/Caddy/sites stack in `/opt/httpeers`: its own
directory `/opt/httpeers-llm`, its own compose project `httpeers-llm`, its own bridge network.
Caddy does not route to it and nothing about it is public: members reach the hub over the mesh
(through `relay.httpeers.net`), invitations open `https://llm-chat.httpeers.net/mesh.html`, and
the LLM backend is OpenRouter.

| Service | Reachable from | Notes |
| --- | --- | --- |
| `hub` | the mesh; its door only from Traefik | `ghcr.io/statewalker/httpeers-hub:sha-<commit>` |
| `traefik` | **`127.0.0.1:8080` on the server only** | basic auth (except LiteLLM's paths), then the door secret. Admin UI via SSH tunnel |
| `litellm` | the appliance network only | models from `litellm/config.server.yaml` (OpenRouter) |
| `postgres` | the appliance network only | LiteLLM's keys and spend |

### The admin UI

```sh
ssh -N -L 8080:127.0.0.1:8080 kotelnikov@163.172.46.87
# then open http://127.0.0.1:8080/ -- ADMIN_USER / ADMIN_PASSWORD from the server's .env:
ssh kotelnikov@163.172.46.87 'grep -E "^ADMIN_(USER|PASSWORD)=" /opt/httpeers-llm/.env'
```

**Use local port 8080** (or `localhost:8080`): the door answers only the Host values in
`HUB_DOOR_ALLOWED_HOSTS`, and a tunnel on another local port gets a 421. Minting an invitation
without the UI, on the server:

```sh
cd /opt/httpeers-llm && set -a && . ./.env && set +a
curl -s -u "$ADMIN_USER:$ADMIN_PASSWORD" -H 'content-type: application/json' \
  -d '{"roles":["member"]}' http://127.0.0.1:8080/hub/api/invitations    # .link is the join URL
```

### How a change reaches it

`.github/workflows/llm-appliance.yml`, on a push to `main` touching the hub, the packages or
this directory:

1. **publish** builds `apps/hub/Dockerfile` and pushes `ghcr.io/statewalker/httpeers-hub` as
   `sha-<commit>` and `latest`. The image carries this directory's deployment files under
   `/appliance` (compose files, LiteLLM and Traefik config, `scripts/health.sh`, `server/`), so
   one sha pins the code and the configuration together. A pull request builds the image
   without pushing it.
2. **deploy** (only when the repository variable `LLM_DEPLOY_ENABLED` is `true`) connects over
   SSH with a **forced-command key** and sends `deploy <sha>`. Whatever the client sends, that key
   runs only `/opt/httpeers-llm/bin/deploy.sh` (`server/deploy.sh`), which accepts a 40-hex sha and
   nothing else. It pulls that sha's image, copies `/appliance` into `releases/<sha>/`,
   and runs `docker compose up -d --wait`. It then checks that the hub's peerId is unchanged,
   `scripts/health.sh` passes, and LiteLLM lists models through the door. When any check fails
   it brings the previous release back up and fails the job.

**Why this mechanism** rather than the relay's plain SSH key or a pull-based updater:

- The relay's `DEPLOY_SSH_KEY` can run any command as a `docker`-group user, which is root in
  effect. This key is `restrict`ed (no pty, no forwarding) and can only choose which CI-built
  image runs. GHCR, which only this repository's workflows can write to, is the trust anchor.
- A pull-based updater (Watchtower, a timer polling GHCR) updates images but not compose files.
  Its failures show in no pull request and in no run list, and it needs a registry poll loop
  on the host. The push model gives a red job when a deploy does not verify.
- A failed deploy prints container **status only**, never logs. The Actions log of a public
  repository is public, and the hub's or LiteLLM's logs can name invitations, keys or
  request bodies.

Measured on the server, 2026-09-18:

- LiteLLM's first start against an empty database took about 2.5 min (migrations), hence
  `compose.server.yml`'s `start_period: 600s`.
- Traefik answered 404 for a few seconds after `--wait` returned, hence the door wait in
  `deploy.sh`.
- With `APPLIANCE_DATA_DIR` set, a deploy recreates `hub`, `litellm` and `traefik` but not
  `postgres`. Expect about a minute without the LLM service per deploy.

### Layout on the server

```
/opt/httpeers-llm/
  .env                 mode 600: every secret, plus COMPOSE_PROJECT_NAME, COMPOSE_FILE
                       (compose.yml:compose.server.yml:compose.release.yml),
                       APPLIANCE_DATA_DIR=/opt/httpeers-llm/data, OPENROUTER_API_KEY
  data/hub/            the hub's identity and state   } back these up; see "Backup and data"
  data/postgres/       LiteLLM's database              }
  releases/<sha>/      one release's /appliance files, .env and data symlinked in,
                       and compose.release.yml pinning the hub image
  current -> releases/<sha>
  bin/deploy.sh        installed by hand from server/deploy.sh
  deploy.log           one line per deploy
```

Operating it by hand, on the server: `cd /opt/httpeers-llm/current && docker compose ps` (or
`logs hub`). After editing `.env`, run `bin/deploy.sh redeploy`. `bin/deploy.sh status` shows the
running release. **Roll back** with `bin/deploy.sh deploy <older sha>`: every `sha-` image of
the last three releases stays on the host, and any older one is pulled again from GHCR.

### One-time setup (done 2026-09-18; repeat only to rebuild the host)

1. `install -d -o kotelnikov -m 750 /opt/httpeers-llm` (as root), then in it `data/`,
   `releases/`, `bin/` (mode 700).
2. `.env`: generate every secret on the server, as in "Secrets" above (`openssl rand`, the
   htpasswd hash single-quoted), and add `COMPOSE_PROJECT_NAME=httpeers-llm`,
   `COMPOSE_FILE=compose.yml:compose.server.yml:compose.release.yml`,
   `APPLIANCE_DATA_DIR=/opt/httpeers-llm/data`, `HUB_JOIN_PAGE_URL` and
   `OPENROUTER_API_KEY`. Send the OpenRouter key over stdin, never on a command line. Mode 600.
3. `scp server/deploy.sh` to `bin/deploy.sh.new`, then `mv` it over `bin/deploy.sh`. The
   rename matters: `sh` reads a script while it runs, and overwriting a running deploy in place
   corrupts it. **Re-install it by hand after every change to `server/deploy.sh`**, because the
   copy inside the image is only for reference.
4. The key: `ssh-keygen -t ed25519 -N "" -C llm-deploy@httpeers -f k`. Append
   `restrict,command="/opt/httpeers-llm/bin/deploy.sh" <k.pub>` to `~kotelnikov/.ssh/authorized_keys`.
   Then `gh secret set LLM_DEPLOY_SSH_KEY < k` and `shred -u k k.pub`.
5. The repository variables: `gh variable set DEPLOY_KNOWN_HOSTS` with the output of
   `ssh-keyscan -t ed25519 163.172.46.87` (compare it with a known fingerprint first), and
   `gh variable set LLM_DEPLOY_ENABLED --body true`. `DEPLOY_HOST` and `DEPLOY_USER` are the
   relay's existing secrets.

## Backup and data

Everything durable lives under `./data/` (gitignored), or under `APPLIANCE_DATA_DIR` when that is
set (`/opt/httpeers-llm/data` on the server):

- `./data/hub/hub.key` — the hub's Ed25519 identity. **Never regenerate this
  without meaning to**: deleting it changes `hub.env`'s `HUB_PEER_ID`, which
  changes every invitation link, every member's mesh address for this hub,
  and LiteLLM's `SERVER_ROOT_PATH` (LiteLLM reads `hub.env` once at its own
  start — restarting the hub with the *same* key changes nothing for
  LiteLLM, but restarting LiteLLM after the hub's key changed picks up the
  new path; **you must also restart `litellm`** after ever deleting
  `hub.key`).
- `./data/hub/state/`, `./data/hub/rules.dl`, `./data/hub/revocations.json`
  — members, invitations, the rule set, and revocations.
- `./data/postgres/` — LiteLLM's Postgres data (keys, spend, added models).

On the server, `deploy/backup` copies all of it off the machine every day: the hub's folder, and a
dump of the database (`../backup/README.md`). Elsewhere, back all of `./data/` up together; `hub.key` and Postgres's data are
independent, but a mismatched restore (an old hub key with a Postgres
snapshot that has newer key/model data tied to a different `HUB_PEER_ID`
under `STORE_MODEL_IN_DB`) is at worst a cosmetic mismatch, not data loss —
LiteLLM's own tables aren't keyed by `HUB_PEER_ID`.

## When the relay reservation is lost

The hub is reachable to anyone not on this host only while `relay.httpeers.net`
holds a **circuit-relay reservation** for it. On **2026-09-19** it did not, for
hours: the hub had been up since the previous evening, its websocket to the
relay was still `ESTABLISHED`, and every member got
`InvalidMessageError: failed to connect via relay with status NO_RESERVATION`.
Restarting the container fixed it. The cause on the relay's side was never
identified — five hours of five-minute probes afterwards showed no repeat, and
the libp2p debug logs were lost when a CI deploy recreated the container.

Three things came out of that, and all three are in the running appliance:

1. **The hub renews its reservation against the relay**, roughly every 22–30
   minutes (a quarter of the two-hour TTL the relay grants, jittered), by
   sending a circuit-relay v2 `HOP RESERVE` over the connection it already
   holds. The relay's reservation store is keyed by peer, so that one request
   renews an entry that exists and re-creates one that does not — the incident
   now heals on the next renewal, without anything having to notice it. It
   reuses the same slot and does not disturb live circuits.
2. **Every transition is logged**, one line each: `relay: reserved on <peer>`,
   `renewed`, `renewal-failed -- <reason>`, `lost`, `restoring`, `restored`.
   `docker compose logs hub | grep '^relay:'` is the history. Before this
   change the supervisor swallowed every error, which is why the incident left
   no trace in the hub's own output.
3. **It is visible and it fails the healthcheck.**
   `GET /hub/api/relay` reports what the relay last answered (status,
   `verifiedAt`, `expiresAt`, `lostSince`, failure counts, last error), the
   admin UI shows it on its `reservation` line, and `GET /hub/api/health`
   answers **503** once the reservation has been lost for more than two
   minutes. The container healthcheck asks that route, and `scripts/health.sh`
   — which gates every deploy — checks it too.

**Docker does not restart an unhealthy container**, and the hub deliberately
does **not** exit when it cannot get its reservation back. With no relay at
all the appliance still serves LiteLLM locally through Traefik on
`127.0.0.1:8080`, and a restart loop would take that away in order to "fix" a
remote-reachability problem a restart may not fix. So an unhealthy hub is a
signal to act on, not an automatic recovery:

```sh
# On the server. What does the relay say?
curl -s -u "$ADMIN_USER:$ADMIN_PASSWORD" http://127.0.0.1:8080/hub/api/relay | jq
docker compose logs hub --since 1h | grep '^relay:'
# Still lost after several minutes, with the relay itself up:
docker compose restart hub
```

If a lost reservation is ever seen to persist past several renewal cycles, the
next step is an `autoheal`-style sidecar (restart on unhealthy) rather than
making the hub exit itself — recorded here so the decision is argued rather
than rediscovered.

## Troubleshooting

- **Members cannot reach the hub: `NO_RESERVATION`.** See "When the relay
  reservation is lost" above — check `GET /hub/api/relay` first; it says
  whether the relay agrees the hub is reserved.
- **The door answers 421, with the right password.** The `Host` you used is not in
  `HUB_DOOR_ALLOWED_HOSTS`. Almost always the door was moved off 8080 (`APPLIANCE_DOOR_PORT`, which
  `compose.local.yml` applies) and that variable was not moved with it — or an SSH tunnel was opened
  on a different local port than the server's. See "The door's port".
- **A model you added is 500/"connection refused" from LiteLLM, but works in `curl` on the host.**
  The endpoint is bound to `127.0.0.1`, which inside a container means the container. See "An LLM
  API already running on this host" — the fix is on the endpoint, not in `api_base`.
- **A chat reply just stops after ~30s with no error.** LiteLLM (like most
  proxies) times out a request; a **non-streaming** call slower than that
  gets a 502 at the mesh edge. Streaming (`stream: true`) has no such limit
  — prefer it.
- **A member is stuck on the relay (`hubLink: relay`) even though you
  expected direct WebRTC.** On a host behind NAT that is the default and
  correct behavior of the plain `compose.yml` (bridge network) — see "Host
  networking" above. It is also the correct fallback for any member whose own
  network blocks WebRTC, regardless of the hub's networking. A third cause:
  the WebRTC link worked but the hub's relay had no reservation slot left
  (`RESERVATION_REFUSED`). The page then shows `Connected (relay)` with a note
  saying the hub refused it a reservation; it works, but other members cannot
  reach it until it reconnects to a hub with a free slot. (On the
  httpeers.net server, with a public address, members measured `direct`.)
- **`docker compose up` hangs with `litellm` unhealthy.** Check
  `docker compose logs litellm` for `litellm-entrypoint: timed out ... waiting
  for /data/hub/hub.env` — this means the hub itself failed to start (check
  `docker compose logs hub`; the most common cause is no outbound internet
  access to `relay.httpeers.net`).
- **The LiteLLM dashboard lands on "not found" at `/ui`.** You entered
  through `/peers/<id>/llm/ui/login/` in a browser that already holds
  LiteLLM's `token` cookie: its client router does not know the mesh path and
  leaves for the origin root. Enter through `/peers/<id>/llm/ui/` instead —
  see "The dashboard's entry point". On the local door, `/ui` now answers a
  307 back into the prefixed dashboard; on a mesh origin it cannot, so use
  the link on the page. (An earlier edition of this file advised the opposite,
  for an unauthenticated redirect to `127.0.0.1:4100` that the passthrough's
  location rewriting has since covered —
  `docs/research/2026-09-15-llm-appliance-spikes/litellm-ui-through-mesh.md`,
  `apps/hub/src/services/llm/rewrite.ts`.)
- **Rough edges inherited from LiteLLM itself** (not this appliance): a
  couple of the dashboard's very first data-fetch calls after login can 401
  silently (self-heals — most are refetched); a full-page reload while
  logged in can show a burst of 404s on data widgets that self-heals within
  a few seconds (a ServiceWorker dispatch race on the mesh edge, not a
  LiteLLM or hub bug). Both are documented in the spike report above.

## Files

| Path | What |
| --- | --- |
| `../../apps/hub/Dockerfile` | The hub image (multi-stage; build context is the repo root) |
| `bin/prepare.sh` | Probes the host and runs `apps/appliance-prepare` to select a backend/tier, download models, and write `compose.models.yml`, `litellm/config.local.yaml`, `.env` (see "Local models" above) |
| `bin/start.sh` | Prepares if needed, brings up the full local stack, and verifies it end to end (see "Local models") |
| `bin/invite.sh` | Mints an invitation blob-first, with a round-tripped QR (see "Inviting members") |
| `models.json` | The model manifest `bin/prepare.sh` reads by default: tiers, per-model repo/file/size |
| `compose.yml` | The appliance: hub, litellm, postgres, traefik |
| `compose.host.yml` | EXPERIMENTAL: direct WebRTC via host networking (Linux) |
| `compose.models.yml` | GENERATED by `bin/prepare.sh`: one `llama-server` per local model (not committed) |
| `compose.llamaswap.yml` | The llama-swap alternative: one swapping container instead of N resident ones (see "Local models" above; `BENCHMARK.md` has the numbers) |
| `compose.test.yml` | Local smoke test: a fake OpenAI upstream + model registration |
| `compose.server.yml` | The httpeers.net server: the hub pulled from GHCR, OpenRouter models, LiteLLM's long first start |
| `litellm/config.server.yaml` | The server's model list (OpenRouter; the key comes from the environment) |
| `server/deploy.sh` | The server's forced-command deploy script (installed by hand as `/opt/httpeers-llm/bin/deploy.sh`) |
| `e2e/` | The end-to-end run on the real domains, against this machine's appliance or the server's |
| `e2e/REMOTE-CHECK.md` | The manual remote-check procedure — real NAT traversal, a phone or a VM on another network; `e2e.mjs` never covers this |
| `e2e/RESULTS.md` | The recorded outcome of the most recent `REMOTE-CHECK.md` run — a placeholder table until that manual check has actually been performed |
| `../../.github/workflows/llm-appliance.yml` | CI: publish the hub image, deploy it to the server |
| `.env.example` | Secrets template — copy to `.env` |
| `litellm/config.yaml` | LiteLLM's config (the key-header fix; no secrets) |
| `litellm/config.local.yaml` | GENERATED by `bin/prepare.sh`: the local models' LiteLLM entries, routed at each `llamacpp-<id>` service or, under `--llamaswap`, all at the one `llamaswap` service (not committed) |
| `llamaswap/config.yaml` | GENERATED by `bin/prepare.sh --llamaswap`: the swapping service's model groups (not committed; see "llama-swap alternative" below) |
| `litellm-entrypoint.sh` | Waits for the hub's identity, sets `SERVER_ROOT_PATH`/`PROXY_BASE_URL`, execs LiteLLM |
| `traefik/dynamic.yml`, `traefik/dynamic.host.yml` | Traefik's file-provider dynamic config (routers: `litellm` with the door secret only, `admin` with basic auth then the door secret; service); `door-secret.yml` is generated beside it at start |
| `scripts/health.sh` | Smoke-checks the running stack through Traefik |
| `scripts/verify-backend.sh` | Proves the selected GPU backend actually ran, from the running container's own log — the check an operator must run and trust after a GPU bring-up (see "Local models" above and `BACKENDS.md`) |
| `test/fake-llm.mjs`, `test/register-model.mjs` | compose.test.yml's fake upstream and model-registration one-shot |
| `BACKENDS.md` | Which llama.cpp backend actually ran on real hardware, and which only rendered |
| `BENCHMARK.md` | N × llama-server vs. llama-swap: measured memory/latency and the recommendation |

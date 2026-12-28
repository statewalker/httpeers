# Visitor statistics: Umami at stats.statewalker.com

## What it is

Self-hosted [Umami](https://umami.is) 3.5.0 with PostgreSQL 16, the visitor statistics of every
project site (statewalker-root#509; the choice is argued in statewalker-root's
`subjects/sites/research/site-analytics.md`). Umami sets no cookies and hashes each visitor per
website with a rotating salt, so one instance serves every site without linking visitors across
them. Each site is one Umami **website**, and a site's page loads

```html
<script defer src="https://stats.statewalker.com/script.js" data-website-id="<id>"
        data-domains="vcs.statewalker.com"></script>
```

so its `_headers` CSP needs `script-src https://stats.statewalker.com` and
`connect-src https://stats.statewalker.com`. `data-domains` keeps previews and local builds from
counting.

| Service | Image | What it is |
|---|---|---|
| `umami` | `umamisoftware/umami:3.5.0` (pinned digest) | the dashboard, `/script.js` and `/api/send`; on `httpeers_edge` so Caddy reaches it, no published port |
| `umami-db` | `postgres:16.13-alpine` (pinned digest) | the database, on an internal network only Umami and the backup share |
| `umami-backup` | the same PostgreSQL image | `pg_dump` at start and every 24 hours into `UMAMI_BACKUP_DIR`, dumps kept 14 days |

It is a compose project of its own (`httpeers-stats`), beside the edge stack, as the LLM appliance
is: it starts and upgrades without restarting Caddy. Its route is one block in
`deploy/Caddyfile`, `stats.statewalker.com { reverse_proxy umami:3000 }`.

## Layout

| File | What it is |
|---|---|
| `compose.yml` | the three services, the external `httpeers_umami_db` volume, the networks |
| `backup.sh` | the backup service's entrypoint; `backup.sh once` dumps once |
| `.env.example` | `UMAMI_DB_PASSWORD`, `UMAMI_APP_SECRET`, `UMAMI_BACKUP_DIR` |
| `compose.test.yml`, `smoke-test.sh` | the local check: Umami, the Caddy route, a dump |

## How to run it

### Check it locally first

```sh
deploy/umami/smoke-test.sh
```

It starts the stack under another project name with a throwaway volume and network, checks that
`/script.js` answers JavaScript, that `deploy/Caddyfile`'s block reaches Umami from a Caddy on
the same network, and that a dump holds the schema, prints the memory each container uses, and
removes everything. Measured on 2026-12-01: Umami 110 MiB, PostgreSQL 37 MiB, the backup 1 MiB,
idle with an empty database.

### On the server (the human's steps)

1. **Spare memory.** Measure before deploying, and record the numbers on statewalker-root#509:
   ```sh
   free -m && docker stats --no-stream --format '{{.Name}}: {{.MemUsage}}' && df -h /var/lib/docker
   ```
   The stack needs about 150 MiB idle; its limits allow 768 MiB for Umami, 512 MiB for PostgreSQL
   and 128 MiB for the backup. Deploy if `available` in `free -m` is above 1 GiB.
2. **DNS.** In the `statewalker.com` zone at Cloudflare: `A stats <server ip>`, **DNS only** (grey
   cloud: proxied, Caddy's HTTP-01 challenge would not reach the server). Check:
   `dig +short stats.statewalker.com` gives the server's address.
3. **The stack**, from a checkout of this repository:
   ```sh
   scp -r deploy/umami <user>@<host>:<DEPLOY_PATH>/umami
   ```
   then on the server:
   ```sh
   cd <DEPLOY_PATH>/umami
   cp .env.example .env        # fill in both secrets: openssl rand -hex 32
   docker volume create httpeers_umami_db
   docker compose up -d
   docker compose ps           # umami "(healthy)" within about a minute
   ls backups/                 # the first dump, umami-<time>.dump
   ```
4. **The route.** Copy the new `deploy/Caddyfile` and reload Caddy as `deploy/README.md`, "After
   any change to the Caddyfile", says (validate, write in place, reload). Then, from anywhere:
   ```sh
   curl -fsSI https://stats.statewalker.com/script.js   # 200, application/javascript
   ```
5. **The first admin account.** Umami creates `admin` with the password `umami`. Log in at
   `https://stats.statewalker.com` at once, change the password (Settings, Profile), and store it
   in the password manager. Until then anyone can log in.
6. **One website per site.** Settings, Websites, Add: name and domain (`vcs.statewalker.com`,
   `httpeers.com`, `cellb.dev`, ...). Each gets the `data-website-id` its pages load.
7. **Backups off the machine.** The stack in `deploy/backup` dumps this database itself, once a
   day, to another provider (`../backup/README.md`). The dumps here are the quick way back after a
   mistake, from the server itself:
   ```sh
   docker compose exec -T umami-db pg_restore --clean --if-exists -U umami -d umami \
     /backups/umami-<time>.dump
   ```

To undo: `docker compose down` in `<DEPLOY_PATH>/umami` (the volume stays: it is external), remove
the `stats.statewalker.com` block and reload Caddy, delete the DNS record.

## Why it is the way it is

- **Its own compose project.** The edge stack's compose file is copied by hand and `docker compose
  up -d` there can recreate Caddy. Statistics are not worth that risk, and an Umami upgrade (which
  migrates the database on start) should never touch the TLS terminator.
- **The database volume is external.** `docker compose down -v` removes the volumes a project owns;
  the visits recorded cannot be rebuilt, so the volume is created once by hand, as the relay's key
  and RustFS's data are.
- **Dumps in a host directory, not a volume.** A person can copy them off by hand; a dump is written
  under a temporary name and renamed when complete, so a file named `umami-*.dump` is always whole.
- **No telemetry, no update check** (`DISABLE_TELEMETRY`, `DISABLE_UPDATES`): the dashboard asks
  the vendor for nothing.
- **Docker Hub, not ghcr.io, for Umami.** The same image (identical per-platform manifests), from
  the registry PostgreSQL already comes from.

## What will surprise you

| You see | It means |
|---|---|
| `network httpeers_edge declared as external, but could not be found` | the edge stack is not running; start it first (`deploy/README.md`) |
| `external volume "httpeers_umami_db" not found` | step 3's `docker volume create` was skipped |
| Caddy logs `challenge failed` for `stats.statewalker.com` | the DNS record is missing, or proxied (orange cloud) at Cloudflare |
| a site's visits are not counted | its CSP lacks the host, its `data-domains` names another host, or an ad blocker drops the script |

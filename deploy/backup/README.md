# Automatic backups

Once a day, everything on the server that git cannot rebuild is copied, encrypted, to an S3 bucket
somewhere else. Once a week the newest copy is brought back and checked. A backup that fails or
stops coming turns the container unhealthy, and calls an address of your choice.

It is a compose project of its own, `httpeers-backup`. It reads the other stacks and never writes
to them; installing or removing it does not touch them.

## What is backed up

Each part is a snapshot of its own, so one that fails does not cost the others their day.

| Part | What | Why it cannot be rebuilt |
|---|---|---|
| `sites` | the whole bucket the sites are served from, read over S3 | sites whose source is not published by CI any more |
| `umami` | a dump of Umami's database | every recorded visit, the site ids, the accounts |
| `llm` | the LLM hub's folder (`data/hub`) and a dump of LiteLLM's database | the hub's identity, its rules, the keys given out |
| `relay` | the relay's key | every client pins the relay's peerId |
| `caddy` | certificates and the ACME account | can be issued again, within Let's Encrypt's weekly limits |
| `config` | each stack's `.env`, `images.env`, compose file and `Caddyfile` | secrets and settings; `LITELLM_SALT_KEY` opens LiteLLM's stored keys |

RustFS's own users and policies (the per-site keys) are not in it: the sites are copied over S3 so
that they restore into any S3 service, and statewalker-root's `tools/site-keys.mjs` makes the keys again.

Copies are kept 14 days, 8 weeks and 12 months (`BACKUP_KEEP_*`). Only what changed is stored.

## Install

1. **A bucket at another provider than the server's**, and a key limited to it with read and
   write. Nothing else may use the bucket.
2. On the server, copy `compose.yml` and `.env.example` into a folder of their own (for example
   `/opt/httpeers/backup`), then:

   ```sh
   cp .env.example .env && chmod 600 .env
   openssl rand -hex 32       # RESTIC_PASSWORD
   ```

   Fill in the first block of `.env`, and check the three folders in the second.
3. **Keep `RESTIC_PASSWORD` and the bucket's key in a password manager.** Without the password the
   backups cannot be opened by anyone, and the server that holds it is what they are for.
4. Start it, and watch the first backup and the first check:

   ```sh
   docker compose up -d
   docker compose logs -f backup        # BACKUP OK, then VERIFY OK
   ```

The start stops with an error when a folder, network or volume does not exist: compare the names
with `docker network ls` and `docker volume ls`, and set those that differ in `.env`. On a server
without one of the stacks, leave its part out of `BACKUP_PARTS`, make an empty folder and an empty
network, and name them there.

## Look after it

```sh
docker compose ps                        # healthy, or not
docker compose exec backup backup list   # the snapshots
docker compose exec backup backup once   # one more, now (before an upgrade)
docker compose exec backup backup verify # bring the newest back and check it, now
```

A failed run is tried again every hour. The container is unhealthy after 26 hours without a
complete backup, or 9 days without a successful check. **Nobody is told by that alone**, and a
server that is gone reports nothing: set `BACKUP_PING_URL` to a check at healthchecks.io or a
similar service, which writes to you when the daily call does not come.

## Restore

`restore` replaces nothing that exists unless `--force` is given.

```sh
docker compose run --rm restore fetch all /restored   # every file, into ./restored
docker compose run --rm restore <part>                # one part, into its place
docker compose run --rm restore <part> --snapshot <id>
```

`./restored` holds secrets in clear: delete it when you are done.

**On a new server**, in this order. Until the old server stops, two hubs or relays with one
identity must not both be online.

1. Install Docker, and create the folders, external volumes and networks the stacks name.
2. In a folder with `compose.yml` and an `.env` holding the destination, its key and
   `RESTIC_PASSWORD`, and the old server's `BACKUP_HOST`, run `restore fetch config /restored`. Put the stacks' settings back from
   `./restored/config`, with the new names and addresses where they differ.
3. Stop the relay and the hub if they run, then `restore relay`, `restore caddy` and
   `restore llm-hub`.
4. Start only the storage and the two databases, then `restore sites`, `restore umami` and
   `restore llm-db`. If a stack already filled its database on start, stop the application and add
   `--force`.
5. Start everything, and make the sites' keys again with `site-keys.mjs`.

**Into another S3 service:** set `BACKUP_SITES_ENDPOINT`, `BACKUP_SITES_BUCKET`,
`BACKUP_SITES_ACCESS_KEY_ID` and `BACKUP_SITES_SECRET_ACCESS_KEY` in `.env`, then `restore sites`.
A site's folder in the bucket is its host name. **Under other domain names**, rename the folders
after the restore, and change the names in the stacks' settings and in Umami's website list.

## Test

`./smoke-test.sh` needs Docker and takes about a minute and a half. It fills small stand-ins of every
service, backs them up, wipes them, restores them (the sites into another S3 service and bucket)
and compares; and it checks the failures: a database that is down, a wrong password, a missed day,
a restore over existing data or from a damaged backup. CI runs it on every change here.

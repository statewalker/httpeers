# The server: set up by one script, deployed by commit

Three scripts, and nothing else is needed on the machine:

- `bootstrap.sh`, run by a person as root, prepares a server: Docker, the firewall, the deploy user,
  the folders, the volumes, CI's restricted keys, the settings. Again at any time: it adds what is
  missing and changes nothing that exists.
- `deploy.sh` is the only thing CI's key can run. It puts one commit into service, checks it, and
  goes back to what ran before when the check fails.
- `restore.sh` brings a whole deployment back from its backup onto a prepared server, under the same
  names or others.

| Command | What it puts in place | From which image (`ghcr.io/statewalker/…:sha-<commit>`) |
|---|---|---|
| `deploy relay`, `deploy sites` | the service's image | `httpeers-relay`, `httpeers-sites` |
| `deploy edge` | the edge compose file and the Caddyfile | `httpeers-deploy` |
| `deploy umami`, `deploy backup` | that stack's compose file | `httpeers-deploy` |
| `status` | nothing: lists the services | |

The LLM appliance has a script of its own (`../llm-appliance/server/deploy.sh`), which
`bootstrap.sh` installs too.

## A new server, from nothing

Debian or Ubuntu, with this repository and Node.js on your own machine.

1. Describe the environment and write its settings (`../env/README.md`). **Its file must be in
   `deploy/env/` on `main`**: the server takes its Caddyfile from the commit, by the file's `name`.
2. Make the two CI keys, then copy the scripts, the settings and the keys, and run the first one:
   ```sh
   ssh-keygen -t ed25519 -N '' -C edge-deploy -f edge_deploy
   ssh-keygen -t ed25519 -N '' -C llm-deploy -f llm_deploy
   ssh root@<host> mkdir -p setup/llm-appliance
   scp -r deploy/server ~/my-environment *_deploy.pub root@<host>:setup/
   scp -r deploy/llm-appliance/server root@<host>:setup/llm-appliance/
   ssh root@<host> 'cd setup && server/bootstrap.sh --user deploy --path <paths.edge> \
     --llm-path <paths.llm> --settings my-environment \
     --edge-key edge_deploy.pub --llm-key llm_deploy.pub && rm -r my-environment'
   ```
3. The relay's identity. For a new, separate deployment add `--new-relay-key` in step 2, and back
   the key up. **Moving or rebuilding a deployment**, go to "Bring a deployment back" instead: its key
   must be restored before the first deploy, because every client pins it.
4. Give the keys and the address to GitHub (`EDGE_DEPLOY_SSH_KEY`, `LLM_DEPLOY_SSH_KEY`,
   `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_KNOWN_HOSTS`, `EDGE_DEPLOY_FORCED=true`), then run the
   workflows by hand: `stacks` with `edge`, then `umami`, then `llm-appliance`, and `backup` last,
   because it joins the networks of the others.
5. Create the bucket in the storage. Until it exists every site answers 500.

`bootstrap.sh` opens 22, 80, 443 and 3478 in `ufw`. A firewall at the provider is yours to open.
It does not touch DNS.

## Bring a deployment back

On a new server prepared by steps 1 and 2 above, without `--new-relay-key`. The old relay and hub must
be stopped: two with one identity must not both be online.

1. Write `old-backup.env`: `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `AWS_ACCESS_KEY_ID`,
   `AWS_SECRET_ACCESS_KEY`, `AWS_DEFAULT_REGION` and `BACKUP_HOST` of the **old** server's backup, from
   the password manager. The new server's own backup, in its `backup/.env`, has another repository.
2. The passwords in the new settings may be new ones, except `LITELLM_SALT_KEY`: without the old
   value, the provider keys LiteLLM stored cannot be opened.
3. Copy it and `deploy/backup` beside the scripts, and run one command with a commit of `main` whose
   `stacks` workflow has published its image:
   ```sh
   scp old-backup.env root@<host>:setup/ && scp -r deploy/backup root@<host>:setup/
   ssh root@<host> 'cd setup && server/restore.sh --from old-backup.env --commit <sha> \
     --path <paths.edge> --llm-path <paths.llm> --llm-commit <sha of a published hub image> \
     --rename old.example=new.example; rm old-backup.env'
   ```
   `--rename`, once per domain, only when the names change; the longest match wins. Without
   `--llm-commit` the LLM appliance is left out, and so is this server's own backup, which joins its
   network.
4. Then the DNS, and the sites' publishing keys (statewalker-root's `tools/site-keys.mjs`).

It restores the identities, starts the stacks, then restores the sites, the statistics and the LLM
appliance's database. **It changes nothing on a server that already holds data**, unless `--force`
is given. Sites kept in another S3 service (`S3_ENDPOINT`) are left alone, with `--force` too: that
service may hold newer ones than the backup. A renamed site keeps the old addresses inside its pages until it is published again.
`restore-drill.sh` plays the whole of it: a server is lost and comes back under other names, in about
a minute, with the relay, sites server, Umami and RustFS that run in production.

## What happens in a deploy

```
GitHub Actions
  test ─► publish (an image, sha-<commit>) ─► deploy ─ ssh "deploy <name> <sha>" ─► deploy.sh on the server

  deploy.sh, a service:  pull ─► pin it in images.env ─► up ─► verify ─► or the previous image again
  deploy.sh, a stack:    pull ─► check the files ─► put them in place ─► up ─► verify ─► or the previous files again
```

- **Files are checked before they replace anything.** Compose reads the new file with this server's
  `.env`, and Caddy the new Caddyfile. When one refuses, the running one is not touched.
- **`deploy edge` restarts only what changed.** Caddy reloads a new Caddyfile without a restart, and
  a newer ingress image is never pulled by it (`docker compose pull caddy`, by a person). A service
  that the commit removes is stopped, and so is one that a failed commit added. A
  commit that changes the `caddy` or `rustfs` service does restart it, so a merge never deploys the
  stacks: a person runs the `stacks` workflow.
- **`ENVIRONMENT` in the edge `.env`** names the environment whose Caddyfile is taken. Without it,
  `production`.

| Path on the server | What it holds |
|---|---|
| `<DEPLOY_PATH>/docker-compose.yml`, `Caddyfile`, `.env` | the edge stack |
| `<DEPLOY_PATH>/umami/`, `<DEPLOY_PATH>/backup/` | the other two, each with its `.env` |
| `<DEPLOY_PATH>/bin/deploy.sh` | the script |
| `<DEPLOY_PATH>/images.env` | `RELAY_IMAGE=…` / `SITES_IMAGE=…`: the image each service runs; absent means `:latest` |
| `<DEPLOY_PATH>/releases/`, `previous/` | the files of the last three commits, and those a failed deploy goes back to |
| `<DEPLOY_PATH>/deploy.log` | one line per deploy: what, commit, ok or FAILED |
| `<DEPLOY_PATH>/compose.log` | what compose said in the last deploys, for the deploy user only: the workflow's log is public and says only that it failed |

## On a server that already runs

`bootstrap.sh --no-firewall` does steps 1 and 3 below, or do them by hand. **Before the first
`deploy edge`, `umami` or `backup`**, compare the files there with this repository's: the deploy
replaces them. Every stack's `.env` must be readable by the deploy user (Umami's was made by root:
`chown`), or the deploy is refused.

Once, on the server, as the deploy user (the one in `DEPLOY_USER`, a member of the `docker` group):

1. Copy the compose file and the script, from a checkout of this repository:
   ```sh
   scp deploy/docker-compose.yml <user>@<host>:<DEPLOY_PATH>/docker-compose.yml.new
   scp deploy/server/deploy.sh <user>@<host>:<DEPLOY_PATH>/deploy.sh
   ```
   then on the server:
   ```sh
   cd <DEPLOY_PATH>
   diff docker-compose.yml docker-compose.yml.new   # the relay and sites image lines, and any new service
   mv docker-compose.yml.new docker-compose.yml
   install -m 755 -D deploy.sh bin/deploy.sh && rm deploy.sh
   ```
   The compose file reads `RELAY_IMAGE` and `SITES_IMAGE`; without `images.env` it runs `:latest`
   as before, so this step changes nothing yet.
2. Create the key, on any machine:
   ```sh
   ssh-keygen -t ed25519 -N '' -C edge-deploy@httpeers -f edge_deploy
   ```
3. Authorise it on the server, restricted to the script — one line in `~/.ssh/authorized_keys`:
   ```
   restrict,command="<DEPLOY_PATH>/bin/deploy.sh" ssh-ed25519 AAAA... edge-deploy@httpeers
   ```
4. Check it from your machine: `ssh -i edge_deploy <user>@<host> status` lists the services;
   `ssh -i edge_deploy <user>@<host> id` answers `DEPLOY FAILED: unknown command`.
5. Give it to CI and switch the workflows over:
   ```sh
   gh secret set EDGE_DEPLOY_SSH_KEY -R statewalker/httpeers < edge_deploy
   gh variable set EDGE_DEPLOY_FORCED -R statewalker/httpeers --body true
   rm edge_deploy edge_deploy.pub
   ```
   `DEPLOY_KNOWN_HOSTS` (already set for the LLM appliance) pins the server's host key.
6. Run `relay` and `sites` once by hand (Actions → the workflow → Run workflow) and check both
   deploy jobs end with `DEPLOYED`.
7. Remove the old unrestricted key: its line in `~/.ssh/authorized_keys`, and the
   `DEPLOY_SSH_KEY` secret (`gh secret delete DEPLOY_SSH_KEY -R statewalker/httpeers`).

## Why it is the way it is

- **A key that can only name a commit.** A plain SSH key for a `docker`-group user is root on the
  host. This key runs `deploy.sh` whatever the client sends, and the script accepts
  `deploy <service or stack> <40-hex sha>` and `status` only. The worst a stolen key can do is put
  back into service what this repository's CI already published from `main`.
- **Images pinned by commit, not `:latest`.** The server runs the exact image CI built for the
  commit it deployed, and "the previous image" is a definite thing to roll back to.
- **Deploys only after CI.** `relay.yml`, `sites.yml` and `llm-appliance.yml` run the shared CI
  first; a commit that fails it is neither published nor deployed.
- **Checks on the server, output without logs.** The relay must report the same peerId as before
  (it is in every address clients dial) and advertise a `/dns4/` address, never a container
  address; sites must answer HTTP. The script prints status lines only: the Actions log of this
  repository is public.
- **The compose files travel in an image.** The key can send no file; the registry is what the
  server trusts, and only this repository's workflows write to it.

## Adding a service to the edge stack

A service added to `deploy/docker-compose.yml` runs once someone deploys `edge` (the `stacks`
workflow), after steps 1 and 2. By hand instead, where the script is not installed: steps 1 to 4.
The STUN server (`stun`, see `deploy/README.md`, "The STUN server") is the example; for another
service the firewall and checks differ, the steps do not.

1. **Firewall.** On the host (and in the provider's firewall, if any):
   ```sh
   sudo ufw allow 3478/udp
   sudo ufw allow 3478/tcp
   ```
   **Docker bypasses `ufw`**: published ports go through Docker's own iptables chain, ahead of
   `ufw`'s rules, so `3478` is open to the internet as soon as `docker compose up -d stun` runs
   (step 3), with or without these rules. Only a provider-level firewall in front of the host
   can still keep it closed. The `ufw` rules document the intent.
2. **DNS.** `stun.httpeers.net` is answered by the `*` A record; confirm, from anywhere:
   ```sh
   dig +short stun.httpeers.net    # must equal: dig +short relay.httpeers.net
   ```
3. **The compose file**, as in step 1 of "How to install it":
   ```sh
   scp deploy/docker-compose.yml <user>@<host>:<DEPLOY_PATH>/docker-compose.yml.new
   ```
   then on the server:
   ```sh
   cd <DEPLOY_PATH>
   diff docker-compose.yml docker-compose.yml.new   # expect the new service, nothing else
   cp -p docker-compose.yml docker-compose.yml.bak  # what "To undo" restores
   mv docker-compose.yml.new docker-compose.yml
   docker compose up -d stun                        # starts stun only; nothing else restarts
   docker compose ps stun                           # "(healthy)" within about a minute
   ```
   `up -d stun` touches no other container. A bare `docker compose up -d` would also recreate any
   service whose definition changed since it last started — Caddy included — so name the service.
4. **Check it from outside the server** (from the server, `127.0.0.1` answers with Docker's
   bridge address, which proves less):
   ```sh
   turnutils_stunclient stun.httpeers.net    # "UDP reflexive addr: <your public ip>:<port>"
   ```
   and the browser `srflx` check in `deploy/README.md`. No answer: the firewall (step 1) first,
   then `docker compose logs stun`.

To undo, on the server:
```sh
cd <DEPLOY_PATH>
docker compose rm -sf stun                    # stop and remove the container
mv docker-compose.yml.bak docker-compose.yml  # the file as it was before step 3
sudo ufw delete allow 3478/udp
sudo ufw delete allow 3478/tcp
```
and close `3478` in the provider's firewall if you opened it there.

## What will surprise you

| You see | It means |
|---|---|
| `DEPLOY FAILED: the relay's peerId CHANGED: … (was the relay_key volume lost?)` | the relay started with a new identity; the script rolled back, but restore the `httpeers_relay_key` volume before anything else restarts the relay |
| `DEPLOY FAILED: cannot pull ghcr.io/statewalker/httpeers-relay:sha-…` | the image for that commit was not published (the publish job failed or was skipped) |
| `ROLLBACK ALSO FAILED -- relay needs a human` | the previous image does not verify either; look at `docker compose logs relay` on the server |
| `Caddy refuses the new Caddyfile` | nothing changed; the reason is in `releases/<commit>/caddy.log` on the server, not printed because it could hold a value of `.env` |
| `compose refuses the new … file with this server's .env` | the commit needs a setting the `.env` does not have |
| `DEPLOY FAILED: another deploy holds the lock` | a deploy has run for 10 minutes; the lock is `<DEPLOY_PATH>/.deploy.lock` |
| `turnutils_stunclient stun.httpeers.net` times out, `docker compose ps stun` says healthy | `3478/udp` is closed in a firewall in front of the container: the healthcheck runs inside it |
| `Permission denied (publickey)` in the deploy job | `EDGE_DEPLOY_FORCED` is `true` but the key is missing from `authorized_keys`, or the secret holds a different key |

## Reference

| Command (over SSH, or `bin/deploy.sh …` on the server) | Effect |
|---|---|
| `deploy relay <sha>` / `deploy sites <sha>` | run, verify, or roll back that commit's image |
| `status` | services, their images and states |

| GitHub setting | Purpose |
|---|---|
| secret `EDGE_DEPLOY_SSH_KEY` | the forced-command key |
| variable `EDGE_DEPLOY_FORCED=true` | deploy through `deploy.sh` (otherwise the workflows pull `:latest` with `DEPLOY_SSH_KEY`) |
| variable `DEPLOY_KNOWN_HOSTS` | the server's host key |
| secrets `DEPLOY_HOST`, `DEPLOY_USER` | where to connect |

## Test

`sudo SMOKE_ON_THIS_MACHINE=1 deploy/server/smoke-test.sh`, only on a machine to throw away (CI runs
it): it prepares the machine twice, deploys the three stacks under the names of `example.json`, and
checks that a broken Caddyfile is refused and that a commit that does not start is rolled back. Not
covered: installing Docker, the firewall, certificates, and the LLM appliance's deploy.

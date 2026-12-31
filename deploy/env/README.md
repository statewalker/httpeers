# One file describes an environment

Every domain name and public setting of a deployment is in one JSON file. The Caddyfile, the
settings of each stack and the GitHub variables that send the sites there are generated from it.
**Under other names, on another server, only this file and the secrets change.**

| File | What it is |
|---|---|
| `production.json` | our deployment. `deploy/Caddyfile` is generated from it |
| `example.json` | the same under other names; a test checks that none of ours is left |
| `environment.mjs` | reads and checks the file, and generates everything (pure functions) |
| `env.mjs` | the command |
| `dns.sh` | previews and changes the DNS records, with [DNSControl](https://docs.dnscontrol.org) |

## Change something in production

Edit `production.json`, then:

```sh
node deploy/env/env.mjs caddyfile --write
node --test deploy/env/*.test.mjs
```

Commit both files. A test fails when the Caddyfile is out of date. After the merge, run the `stacks`
workflow with `edge` (`../server/README.md`), or by hand follow `../README.md`, "After any change to
the Caddyfile". Its steps matter: a file replaced with `mv` is not the one Caddy reads.

## Make another environment

1. Copy `production.json` and change the names under `domains`. Each is written once and used as
   `${name}` in the rest of the file, so subdomains, redirects, the relay's address, the statistics
   host and the chat page all follow. Then the bucket and the folders, when they differ.
2. Put the secrets in a file outside the repository, one `NAME=value` per line. The command names
   those that are missing. Those of an existing deployment are in its backup
   (`../backup/README.md`, `restore fetch config`). **Give it a backup storage and password of its
   own** (`RESTIC_REPOSITORY`, `RESTIC_PASSWORD` and the key), not the other deployment's.
3. See what comes out, then write it. **Where the stacks already run**, first copy each live `.env`
   into the output folder as `edge.env`, `umami.env`, `llm.env` and `backup.env`: `plan` then says
   what would change, and which settings made by hand there would be lost.

   ```sh
   node deploy/env/env.mjs plan  my.json --secrets ~/my-secrets --out ~/my-environment
   node deploy/env/env.mjs write my.json --secrets ~/my-secrets --out ~/my-environment
   ```

| Generated | Where it goes |
|---|---|
| `edge.env`, `umami.env`, `llm.env`, `backup.env` | each stack's `.env`: `../server/bootstrap.sh --settings` puts them there |
| `Caddyfile` | to look at. A server takes its own from the commit, by `ENVIRONMENT` in `edge.env`, so the environment's file must be in this folder on `main` |
| `dns-names.txt` | the names that need an `A` record to the server; `dns.sh` makes them |
| `github-variables.json` | variables of the GitHub organization, or of an environment to publish to both places (statewalker-ci's README, "Where sites are published") |

Both commands name the settings that change, those that would be removed, the optional ones without
a value, and the names in the secrets file that no stack knows. They never print a value.

**Not covered yet:** names built into applications (the relay's address in the browser libraries,
the session zone, the statistics host in a site's pages). They are the next tickets of
[statewalker-root#1117](https://github.com/statewalker/statewalker-root/issues/1117).

## The DNS records

```sh
export GANDI_DNS_TOKEN=…        # a Gandi personal access token for every domain, allowed to manage DNS
export CLOUDFLARE_DNS_TOKEN=…   # a Cloudflare API token with Zone:Read and DNS:Edit on the zones
deploy/env/dns.sh preview deploy/env/production.json <server's address>
deploy/env/dns.sh push    deploy/env/production.json <server's address>   # shows it, asks, does it
```

- **It adds and moves our own names, and removes nothing.** Mail, verifications and names that lead
  elsewhere are not in the configuration, and `NO_PURGE` leaves them alone. So does the zone's list
  of name servers.
- **Read the records "not being deleted" in the preview.** They are what the zone holds beside our
  names. An `A` or `AAAA` there that still has the old address stays behind in a move, such as the
  bare `httpeers.net`, which no block of the Caddyfile serves. Delete or change it by hand.
- **A name that is a `CNAME` today cannot become an `A` record this way**: delete the `CNAME` first.
- **The first run on production adds names.** Those that only the `*` record answers today, such as
  `relay`, get a record of their own.
- **Before a move**, lower the zone's `ttl` to 300, push, and wait for the old one (an hour) to
  pass: the way back is then minutes too.
- The server's address is an argument and not in the file, because this repository is public.

The `dns` workflow shows the preview from GitHub, when started by hand, once it has the two tokens
and `SITES_SERVER_ADDRESS`. It cannot change a record. `dns.smoke-test.sh` runs the real DNSControl
on zone files.

## The file

| Key | What it sets |
|---|---|
| `domains` | the names, each once |
| `services` | the hosts of the relay, the storage, STUN, the statistics and the chat page |
| `sessions` | zones where every name is a session with the same shell, and who may frame them |
| `wildcards` | zones where every other name is a site; `token` is the DNS token's variable; `exactNames` says whether single names under it also use that token (`dns`) or are checked over HTTP (`http`) |
| `sites` | sites with a name of their own. One under a wildcard needs no entry |
| `apps` | applications that run on the server in a container of their own: the address (`name`), the zone whose every name is a page made in the application (`pages`), and the container's name and port on the network `httpeers_apps` (`service`) |
| `redirects` | names that lead elsewhere; `{uri}` keeps the path; `paths` are tried first, in order |
| `zones` | the DNS zones the names are in: which service holds each (`gandi` or `cloudflare`) and the records' `ttl` in seconds (`1` is Cloudflare's "automatic") |
| `repositories` | the git repositories the backup keeps a copy of |
| `storage.endpoint`, `storage.region` | only when the sites are in another S3 service than our RustFS: its address, and its region if it needs one. `services.storage` is then left out |
| `storage.bucket`, `paths`, `acmeEmail` | the bucket, the folders on the server, Let's Encrypt's contact |

## The Caddyfile

- **Order does not matter between blocks.** Caddy takes the most specific name, so an exact name
  beats the wildcard. A new site under a wildcard needs no edit, no record and no reload.
- **Wildcards need a DNS token.** Only the DNS-01 challenge issues them. It takes a Gandi *Personal
  Access Token*, not an API key. Tokens are per zone: widening one would let a leak reach both. That
  is why single `cellb.dev` names use HTTP, and why each zone names its own token.
- **`propagation_delay` is not padding.** Let's Encrypt checks from several places, and Gandi's
  servers do not all have the new record at once. Without the delay, issuance failed with "Incorrect
  TXT record found during secondary validation". If ZeroSSL answers, that failure is invisible:
  check which authority issued the certificate.
- **A snippet, not the global `acme_dns`:** the global form cannot carry the delays.
- **A name outside the wildcards must resolve to the server before its block is loaded**, and at
  Cloudflare be "DNS only": otherwise the HTTP-01 challenge does not reach Caddy.
- **Sessions have their own wildcard and certificate**, because a wildcard covers one label only.
  Each needs its own DNS record (`*.p`). Certificates per name would publish every session's name
  in the public certificate logs. Every session reads one folder, hence the rewritten `Host`.
- **An application is on a network of its own with Caddy** (`httpeers_apps`), not on `edge`: the
  kitchen sink runs people's scripts, which must not reach the storage or the relay. While its
  container does not run, its addresses answer 502 and nothing else is affected.
- **An application under a wildcard needs both its DNS records before its block is loaded** (`kitchen`
  and `*.s.kitchen`), though the zone's `*` answers for them: while the certificate of its pages is
  issued, a TXT record exists below them, and the `*` record then stops for both names.
- **Who may frame a session** is also in `apps/session-shell/src/policy.ts`, for the answers its
  worker makes; a test compares the two.
- **The relay's document needs `Access-Control-Allow-Origin: *`:** browsers read it from other
  origins, while `curl` works without it. The relay itself speaks plain WebSocket behind Caddy, so
  it must announce its public address (`RELAY_ANNOUNCE_ADDRS`, generated).

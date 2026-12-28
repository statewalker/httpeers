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
| `dns-names.txt` | the names that need an `A` record to the server |
| `github-variables.json` | variables of the GitHub organization, or of an environment to publish to both places (statewalker-ci's README, "Where sites are published") |

Both commands name the settings that change, those that would be removed, the optional ones without
a value, and the names in the secrets file that no stack knows. They never print a value.

**Not covered yet:** names built into applications (the relay's address in the browser libraries,
the session zone, the statistics host in a site's pages) and the DNS records themselves. They are the next tickets of
[statewalker-root#1117](https://github.com/statewalker/statewalker-root/issues/1117).

## The file

| Key | What it sets |
|---|---|
| `domains` | the names, each once |
| `services` | the hosts of the relay, the storage, STUN, the statistics and the chat page |
| `sessions` | zones where every name is a session with the same shell, and who may frame them |
| `wildcards` | zones where every other name is a site; `token` is the DNS token's variable; `exactNames` says whether single names under it also use that token (`dns`) or are checked over HTTP (`http`) |
| `sites` | sites with a name of their own. One under a wildcard needs no entry |
| `redirects` | names that lead elsewhere; `{uri}` keeps the path; `paths` are tried first, in order |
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
- **Who may frame a session** is also in `apps/session-shell/src/policy.ts`, for the answers its
  worker makes; a test compares the two.
- **The relay's document needs `Access-Control-Allow-Origin: *`:** browsers read it from other
  origins, while `curl` works without it. The relay itself speaks plain WebSocket behind Caddy, so
  it must announce its public address (`RELAY_ANNOUNCE_ADDRS`, generated).

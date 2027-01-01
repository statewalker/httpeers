# @statewalker/httpeers-site

The httpeers website, at **https://httpeers.com**, built by the statewalker site kit,
[`@statewalker/site-astro`](https://www.npmjs.com/package/@statewalker/site-astro) (`sw-site`:
Astro and Starlight with Observable cells). It holds what the mesh is for, how to use it, its
architecture, the security model, the guides, the packages' READMEs and **live examples that run
the libraries in the visitor's tab**. `site.json` says what the site holds (the sidebar, and the
repository's Markdown files it renders as pages); `content/` holds the pages written for the site,
`design/` its look, `lib/` the code the cells import. Private: never published to npm.

```sh
pnpm install                                               # at the repository root
pnpm --filter "@statewalker/httpeers-site^..." run build   # the packages the cells import (exports → dist/)
npx -y -p @statewalker/site-astro@0.3.0 sw-site dev site   # serve with live reload
npx -y -p @statewalker/site-astro@0.3.0 sw-site check site # build, then open every page in Chromium
pnpm --filter @statewalker/httpeers-site typecheck         # lib/ type-checks
```

The packages' `exports` point at `dist/`, so build them before `dev` or `check`, and again after
changing one. `check` builds the site into `dist/`, opens every page in Chromium (Playwright's:
`npx playwright install chromium` once) and fails on a cell error, a console error, a broken link
or `#anchor`, an accessibility finding (light and dark) or a page wider than a 360px phone.

## What is where

```
site.json              title, sidebar, `files` (the repository Markdown rendered as pages),
                       statistics and the privacy link
content/index.md       home (a landing page: the hero comes from its front matter)
content/docs/          getting started, architecture, access control, joining a mesh, and the
                       packages' and apps' index pages
content/examples/      the live examples: one page each, plus the overview with the deployed demos
design/                the site's look, a Starlight plugin over the kit's base design (below)
lib/examples/<slug>.ts the live examples: each exports run(out), and throws (expect) when what it
                       demonstrates did not happen
lib/runner.ts          runs an example in the page and shows its transcript (lib/example.css)
lib/check.ts           the site's own part of `sw-site check` (known findings; none today)
public/favicon.svg     the three-peer mark
```

## Live examples

Each example is one TypeScript module in `lib/examples/`. Its page holds a `run` cell that calls
`runExample(run)` from `lib/runner.ts` when the reader presses **Run**, and the module's source in
a fence with `src="site/lib/examples/<slug>.ts"`, so the code shown is the code run. They join
peers with `pairedLinks` from `@statewalker/httpeers-bridge/ports` (MessagePorts) instead of
libp2p, so they need no relay and send nothing over the network:

| Example | Shows |
| --- | --- |
| `mesh-over-ports` | Two peers serving FetchHandlers to each other; a forged `x-httpeers-peer` overwritten; a 404 from the mount table |
| `access-tokens` | Biscuit tokens minted by a hub, `withAccess` and a Datalog policy: member, admin, no token, a token in the wrong hands, a foreign mesh's token |
| `delegation` | Attenuation: Alice appends `check if self_peer(Bob)` and a shorter expiry to her token without the hub; accepted at Bob, refused at Dave; an appended `role("admin")` grants nothing; a tampered token and the same token sent by Carol are refused |
| `app-grants` | An application's own Biscuit, sent in `Authorization`: Bob's app grants Alice a right, Alice narrows it for Carol, Bob binds it to the proven caller; refused for the removed right, in Alice's hands, tampered, or without membership |
| `hub-invitation` | `createHub` in the tab, an invitation as a QR code, redeemed once over the hub's `/.well-known/invite`, refused on replay, then the mesh view with the token |

An example throws (`expect` in `lib/examples/output.ts`) when what it demonstrates did not happen.
The cell rethrows it after showing the transcript, so the page's cell fails and `sw-site check`
fails with it (`/examples/<slug>/ cell: content/examples/<slug>.md:16: Error: unexpected: …`).
`sw-site check` presses each page's Run button itself. To add an example, write
`lib/examples/<slug>.ts`, copy a page of `content/examples/`, and add it to `site.json` `nav` and
to the cards of `content/examples/index.md` and `content/index.md`.

The deployed demos (hub, images, app and proxy on `*.httpeers.net`, `apps/demos`) form a real mesh
over the relay; `/examples/` links to them and says how to try them.

## The repository's Markdown

The root README is `/docs/overview/`, `docs/security-model.md` is `/docs/security/`,
`deploy/README.md` and `tools/publish/README.md` are `/docs/deploy/` and `/docs/publish/`, each
package's and app's README is `/docs/packages/<dir>/` or `/docs/apps/<dir>/`, and
`deploy/llm-appliance/README.md` is `/docs/apps/llm-appliance/`. `/docs/packages/` and
`/docs/apps/` are the site's own index pages (`content/docs/packages/index.md`,
`content/docs/apps/index.md`): a package or app added to `files` gets a row there too, packages in
dependency order, as the sidebar and the root README's table list them. `site.json`
`files` maps each file to its page; the kit rewrites relative links between them (a rendered file
goes to its page, anything else to GitHub), so the same file reads on GitHub and on the site. To
publish another file, add it to `files` and `nav`, and to the `paths` of
`.github/workflows/site.yml` if none covers it.

`${…}` in such a file's prose is an inline cell: write code holding it in double backticks
(``` ``fetch(`${base}/x`)`` ```), as on GitHub.

## Design

`design/index.ts` is a Starlight plugin: the kit's `baseDesign` (Tailwind v4, the shadcn/ui token
contract, the light and dark themes) with this site's tokens (`design/tokens.css`: teal, hue about
195, with a blue secondary, as the Astro site had them), Inter and JetBrains Mono, dark code
blocks, the three-peer mark and a top bar with the main links (`components/SiteTitle.astro`), a
grid hero with a gradient headline (`components/Hero.astro`) and a footer in columns with the
privacy link (`components/Footer.astro`). The words the chrome shows are in `design/config.ts`.
`design/theme.css` holds the component styles and the classes the content's HTML uses (`hp-cards`,
`hp-card`, `hp-steps`, `hp-eyebrow`, `hp-band`, the mesh figure). The design reads no content.
Edit `:root` and `.dark` in `tokens.css` to re-skin.

## Old URLs

The site keeps the Astro site's URLs (`/docs/`, `/docs/architecture/`, `/docs/access/`,
`/docs/membership/`, `/docs/security/`, `/docs/deploy/`, `/docs/publish/`,
`/docs/packages/<dir>/`, `/docs/apps/<dir>/`, `/examples/`, `/examples/<slug>/`), so no redirect
is needed; the host serves `/a` and `/a/` alike. A page that moves gets a line in `site.json`
`redirects`.

## Publishing

`.github/workflows/site.yml` calls statewalker/statewalker-ci's `site.yml`, as every kit site
does: it builds and checks the site on every pull request that touches it (or the packages and
Markdown files it renders) and publishes the preview to `pr-<number>-httpeers.httpeers.net`, and it
publishes `main` (and a weekly run) to `httpeers.com`. A site on the httpeers host
(`apps/sites`) is a first-level prefix of the `sites` bucket on `https://s3.httpeers.net`, named
after its domain. The keys are environment secrets, `SITES_S3_ACCESS_KEY_ID` and
`SITES_S3_SECRET_ACCESS_KEY`, of the repository's `site-publish` environment (writes under
`httpeers.com/` and the other hosts this repository publishes) and `site-preview` (writes under `pr-*` only), created by
statewalker-root's `tools/site-keys.mjs`. Without them the site is built and checked, and the
publish job warns that it skipped.

Statistics: Umami at `stats.statewalker.com` (`site.json` `analytics`), cookieless; every footer
links https://statewalker.com/privacy/. Previews get no statistics and `noindex`.

### Why httpeers.com needs its own DNS records and Caddy block

The site lives at **httpeers.com**. httpeers.org, www.httpeers.com and www.httpeers.org redirect to
it with a 301. None of these names is covered by the `*.httpeers.net` wildcard record or
certificate, so each one needs two things:

| Name | DNS (Gandi LiveDNS) | `deploy/Caddyfile` |
| --- | --- | --- |
| `httpeers.com` | `@ A 163.172.46.87` | `reverse_proxy sites:3000`: the sites host serves the `httpeers.com` prefix |
| `www.httpeers.com`, `httpeers.org`, `www.httpeers.org` | `@` / `www` `A 163.172.46.87` | `redir https://httpeers.com{uri} permanent` |

These are exact names, so Caddy gets their certificates over HTTP-01 on port 80, as it does for
`cellb.dev`. They take no `import acme`: that snippet's Gandi token is scoped to httpeers.net, and
the API answers 403 for any other zone.

A name that does not resolve to the server cannot get a certificate. Deploy a Caddyfile block only
after the name's record points at the server. Before that, Caddy logs `challenge failed` for the
name, and the browser shows a TLS error instead of the site.

To go live, in order:

1. In each zone's DNS records at Gandi, set `@` and `www` to `A 163.172.46.87`. Gandi's default
   zone has `www CNAME webredir.vip.gandi.net.`: that explicit record wins over everything else,
   and it sends visitors to Gandi's own forwarding service. Check with
   `dig +short httpeers.com www.httpeers.org`.
2. Deploy `deploy/Caddyfile` as `deploy/README.md` says ("After any change to the Caddyfile").
3. Create the `site-publish` keys (statewalker-root: `node tools/site-keys.mjs statewalker/httpeers
   --domain httpeers.com --preview-name httpeers`, with a further `--domain` for **every** other
   host this repository publishes, `apps/demos/README.md`), then run the workflow (`gh workflow run site.yml -R statewalker/httpeers --ref main`).
4. Check the result: `curl -sI https://httpeers.com/` answers `200`, and
   `curl -sI https://httpeers.org/x` answers `301` with `location: https://httpeers.com/x`.

## Style

Shared with cellb.dev's site: the shadcn token contract, Inter / JetBrains Mono, bordered cards,
grid background, mono eyebrow labels, code windows, CTA band. Different: teal with a blue
secondary, and the three-peer logo. Edit `:root` / `.dark` in `src/styles/global.css` to re-skin.

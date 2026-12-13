---
title: Architecture
description: "How a page's fetch() reaches a handler on another peer: the ServiceWorker edge, the peer router, libp2p and the relay, and the target's own access check."
---

Peers are Node processes and browser pages. Each serves a mount table of HTTP handlers, and each
calls the others with `fetch()`. A **hub** admits members with invitations and mints their
tokens; a **circuit relay** makes browsers reachable; nothing else is central. Every decision
about who may call what is made by the peer being called.

<a id="request-path"></a>

## The request path

<ol class="hp-steps">
<li><span><strong>Page code</strong> <code>fetch(&quot;/peers/&lt;peerId&gt;/photos&quot;)</code><br />An ordinary fetch() on the page&#x27;s own origin. No SDK, no client object, no credentials in the code.</span></li>
<li><span><strong>ServiceWorker edge</strong> <code>httpeers-member · mountEdge</code><br />The page&#x27;s ServiceWorker hands the request to the member. The edge is a local ingress: it strips any x-httpeers-peer the page wrote (a claim, not a fact) and attaches this peer&#x27;s membership token as x-httpeers-token. Authorization passes through untouched, for the target application.</span></li>
<li><span><strong>Peer router</strong> <code>httpeers-core · createPeerRouter</code><br />/{peerId}/… names another peer. The router forwards only what originated at this peer&#x27;s own edge (forwardLocalOnly), so a request from the network cannot make this peer dial a stranger.</span></li>
<li><span><strong>Transport</strong> <code>httpeers-bridge over httpeers-libp2p</code><br />One duplex per call over libp2p. Browsers cannot accept inbound connections, so they hold a reservation on the circuit relay (relay.httpeers.net) and are reached through it; the link reports itself as direct or relay. The Noise handshake proves who is on the other end.</span></li>
<li><span><strong>Target&#x27;s ingress</strong> <code>registerPeer · withAccess</code><br />The target overwrites x-httpeers-peer with the peer the transport proved, verifies the token against the hub&#x27;s peer id (its public key), checks the token was minted for that same peer, derives capabilities from its roles and evaluates its own Datalog policy for the path.</span></li>
<li><span><strong>Handler</strong> <code>(Request) =&gt; Promise&lt;Response&gt;</code><br />A FetchHandler in the target&#x27;s mount table answers. The call resolves as soon as the response head arrives; the body streams back over the same duplex.</span></li>
</ol>

<a id="headers"></a>

## Two headers carry the security

| Header | Carries | Rule |
| --- | --- | --- |
| `x-httpeers-peer` | the peer the _transport_ proved | Every ingress strips it before it writes it (`registerPeer`, `registerAnonymous`, `stripPeerBinding`), so a forged value never survives. It is a header because a header survives a re-created `Request`, which handlers make. |
| `x-httpeers-token` | the membership token (a Biscuit) | Written by the edge, `peerRequest` and the ghost; read by `withAccess` and nothing else. `Authorization` stays the application's. A proxy that re-issues a request outside the mesh strips both headers. |

The [two-peers example](/examples/mesh-over-ports/) shows a forged `x-httpeers-peer`
overwritten; the [tokens example](/examples/access-tokens/) shows a token refused in the wrong
hands. How the token itself is checked: [access control](/docs/access/).

## The libraries, by layer

Lowest first. Each package's root is isomorphic (Node, workers and pages); platform code sits
behind `./node` or `./browser`, and a boundary test in each package enforces it.

<div class="hp-cards">
<div class="hp-card"><p class="hp-card-eyebrow">Contract</p><p class="hp-card-title"><a href="/docs/packages/httpeers-core/">httpeers-core</a></p><p>FetchHandler, the mount table, the peer router, the proven-peer and token headers. No dependencies.</p></div>
<div class="hp-card"><p class="hp-card-eyebrow">Identity &amp; access</p><p class="hp-card-title"><a href="/docs/packages/httpeers-person/">httpeers-person</a>, <a href="https://github.com/statewalker/webrun-capabilities/tree/main/packages/webrun-biscuit">webrun-biscuit</a>, <a href="/docs/packages/httpeers-access/">httpeers-access</a></p><p>Person keys and what they sign; Biscuit tokens in pure TypeScript; who is calling and may they (Datalog policy, revocation, one middleware). No libp2p.</p></div>
<div class="hp-card"><p class="hp-card-eyebrow">Bridge</p><p class="hp-card-title"><a href="/docs/packages/httpeers-bridge/">httpeers-bridge</a></p><p>fetch over any duplex, both directions, the proven caller bound on arrival, outbound calls bounded in number and time. No transport.</p></div>
<div class="hp-card"><p class="hp-card-eyebrow">Transport</p><p class="hp-card-title"><a href="/docs/packages/httpeers-libp2p/">httpeers-libp2p</a></p><p>libp2p nodes, identity keys, relay reservations kept alive, servePeer. The only package that knows libp2p.</p></div>
<div class="hp-card"><p class="hp-card-eyebrow">Mesh roles</p><p class="hp-card-title"><a href="/docs/packages/httpeers-hub/">httpeers-hub</a>, <a href="/docs/packages/httpeers-member/">httpeers-member</a></p><p>The hub: invitations, membership tokens, registries; no transport, so it can run in a tab. The member: one lifecycle for Node and pages, the edge, the gateway.</p></div>
<div class="hp-card"><p class="hp-card-eyebrow">Applications</p><p class="hp-card-title"><a href="/docs/packages/httpeers-ghost/">httpeers-ghost</a>, <a href="/docs/packages/httpeers-share/">httpeers-share</a>, <a href="/docs/packages/httpeers-join/">httpeers-join</a>, <a href="/docs/packages/httpeers-qr/">httpeers-qr</a></p><p>A remote peer&#x27;s app as a page that can reach only that peer; sharing an HTTP service with a mesh; the join widget; invitations as QR codes.</p></div>
</div>

All are published under `@statewalker/*`, for example
[@statewalker/httpeers-core](https://www.npmjs.com/package/@statewalker/httpeers-core). Two
private suites check them as a dependent sees them: `httpeers-conformance` (every entry point
imported, one real mesh with a live relay, hub and two members) and
`httpeers-browser-conformance` (the ServiceWorker edge, reset and reloads, in a real browser).

## The services

<div class="hp-cards">
<a class="hp-card hp-card--link" href="/docs/apps/relay/"><span class="hp-card-title">Circuit relay</span><span class="hp-card-eyebrow">relay.httpeers.net</span><span>A stock libp2p Circuit Relay v2 server. Member of no mesh, holds no directory.</span></a>
<a class="hp-card hp-card--link" href="/docs/apps/sites/"><span class="hp-card-title">Static-site host</span><span class="hp-card-eyebrow">*.httpeers.net</span><span>One site per storage prefix of an S3 bucket, chosen by the Host header. This site is served by it.</span></a>
<a class="hp-card hp-card--link" href="/docs/apps/session-shell/"><span class="hp-card-title">Session shell</span><span class="hp-card-eyebrow">*.p.httpeers.net</span><span>The empty session every random name serves: its own origin, storage and ServiceWorker, for running a peer&#x27;s app isolated.</span></a>
<a class="hp-card hp-card--link" href="/docs/apps/hub/"><span class="hp-card-title">Hub daemon</span><span class="hp-card-eyebrow">Node</span><span>A hub as a Node process: identity, rules, service modules and an admin UI; the LLM appliance builds on it.</span></a>
</div>

The production host runs Caddy, the relay, the sites host, RustFS (the S3 storage behind them)
and a STUN server, behind a wildcard DNS record and wildcard certificates, so a new subdomain changes nothing
there: [the deployment runbook](/docs/deploy/).

## Where code may run

The mount is delivered by a ServiceWorker, and a ServiceWorker controls only same-origin clients.
So code isolated on another origin loses the mount, and code on your origin wields your full mesh
authority. A peer's app therefore runs in a session origin of its own
(`<random>.p.httpeers.net`) that can reach only that peer, never in yours. The
[security model](/docs/security/) works through the safe shapes and the uses to avoid.

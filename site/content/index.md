---
title: "A mesh where everything is a fetch()"
description: "A peer-to-peer mesh where everything is a fetch(): Node processes and browser pages serve HTTP handlers to each other over libp2p, and each peer decides who may call it."
kind: landing
tagline: "Node processes and browser pages serve HTTP handlers to each other over libp2p. A page calls another peer with its own <code>fetch()</code>, through a ServiceWorker edge, and each peer decides who may call it."
cta: { text: Run it in your browser, link: /examples/ }
links:
  - { text: Get started, link: /docs/ }
  - { text: GitHub, link: "https://github.com/statewalker/httpeers" }
---

<figure class="hp-mesh">
<svg class="hp-mesh-wide" viewBox="0 0 560 330" role="img" aria-labelledby="mesh-title mesh-desc">
<title id="mesh-title">An httpeers mesh</title>
<desc id="mesh-desc">Two browser tabs and a Node process call each other with fetch over libp2p. A hub admits members and mints their tokens; a circuit relay makes the browser tabs reachable.</desc>
<defs><marker id="mesh-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" class="arrow"/></marker></defs>
<path class="link" d="M140 92 280 250"/><path class="link" d="M420 92 280 250"/><path class="link" d="M140 92 280 40"/><path class="link" d="M420 92 280 40"/>
<path class="call" d="M190 78 Q280 120 370 78" marker-end="url(#mesh-arrow)" marker-start="url(#mesh-arrow)"/>
<path class="call" d="M140 132 Q160 255 203 268" marker-end="url(#mesh-arrow)"/>
<rect class="box" x="210" y="16" width="140" height="44" rx="10"/><text class="title" x="280" y="36" text-anchor="middle">circuit relay</text><text class="note" x="280" y="51" text-anchor="middle">relay.httpeers.net</text>
<rect class="box box--peer" x="40" y="62" width="150" height="70" rx="10"/><text class="title" x="115" y="84" text-anchor="middle">browser tab</text><text class="note" x="115" y="101" text-anchor="middle">fetch("/peers/B/photos")</text><text class="accent" x="115" y="118" text-anchor="middle">ServiceWorker edge</text>
<rect class="box box--peer" x="370" y="62" width="150" height="70" rx="10"/><text class="title" x="445" y="84" text-anchor="middle">another tab, a phone</text><text class="note" x="445" y="101" text-anchor="middle">/photos → handler</text><text class="accent" x="445" y="118" text-anchor="middle">policy at its ingress</text>
<rect class="box box--hub" x="205" y="232" width="150" height="70" rx="10"/><text class="title" x="280" y="254" text-anchor="middle">hub</text><text class="note" x="280" y="271" text-anchor="middle">invitations · tokens</text><text class="note" x="280" y="288" text-anchor="middle">a tab or a Node process</text>
<rect class="box box--peer" x="400" y="232" width="130" height="70" rx="10"/><text class="title" x="465" y="254" text-anchor="middle">Node process</text><text class="note" x="465" y="271" text-anchor="middle">serves an API,</text><text class="note" x="465" y="288" text-anchor="middle">calls the others</text>
<path class="call" d="M445 132 465 232" marker-end="url(#mesh-arrow)" marker-start="url(#mesh-arrow)"/>
<text class="label" x="280" y="150" text-anchor="middle">HTTP over libp2p</text>
<text class="note" x="144" y="196" text-anchor="end">join: redeem</text><text class="note" x="144" y="208" text-anchor="end">an invitation</text>
</svg>
<svg class="hp-mesh-phone" viewBox="0 0 320 360" role="img" aria-labelledby="mesh-phone-title mesh-phone-desc">
<title id="mesh-phone-title">An httpeers mesh</title>
<desc id="mesh-phone-desc">Two browser tabs and a Node process call each other with fetch over libp2p. A hub admits members and mints their tokens; a circuit relay makes the browser tabs reachable.</desc>
<defs><marker id="mesh-phone-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" class="arrow"/></marker></defs>
<path class="link" d="M82 100 140 56"/><path class="link" d="M238 100 180 56"/>
<rect class="box" x="90" y="10" width="140" height="46" rx="10"/><text class="title" x="160" y="30" text-anchor="middle">circuit relay</text><text class="note" x="160" y="46" text-anchor="middle">relay.httpeers.net</text>
<rect class="box box--peer" x="8" y="100" width="148" height="78" rx="10"/><text class="title" x="82" y="122" text-anchor="middle">browser tab</text><text class="note" x="82" y="142" text-anchor="middle">fetch("/peers/B/photos")</text><text class="accent" x="82" y="160" text-anchor="middle">ServiceWorker edge</text>
<rect class="box box--peer" x="164" y="100" width="148" height="78" rx="10"/><text class="title" x="238" y="122" text-anchor="middle">another tab, a phone</text><text class="note" x="238" y="142" text-anchor="middle">/photos → handler</text><text class="accent" x="238" y="160" text-anchor="middle">policy at its ingress</text>
<path class="call" d="M110 178 Q160 232 210 178" marker-end="url(#mesh-phone-arrow)" marker-start="url(#mesh-phone-arrow)"/>
<text class="label" x="160" y="226" text-anchor="middle">HTTP over libp2p</text>
<path class="call" d="M40 178 40 270" marker-end="url(#mesh-phone-arrow)"/>
<text class="note" x="48" y="250">join: redeem an invitation</text>
<path class="call" d="M270 178 270 270" marker-end="url(#mesh-phone-arrow)" marker-start="url(#mesh-phone-arrow)"/>
<rect class="box box--hub" x="8" y="270" width="148" height="78" rx="10"/><text class="title" x="82" y="292" text-anchor="middle">hub</text><text class="note" x="82" y="312" text-anchor="middle">invitations · tokens</text><text class="note" x="82" y="330" text-anchor="middle">a tab or a Node process</text>
<rect class="box box--peer" x="164" y="270" width="148" height="78" rx="10"/><text class="title" x="238" y="292" text-anchor="middle">Node process</text><text class="note" x="238" y="312" text-anchor="middle">serves an API,</text><text class="note" x="238" y="330" text-anchor="middle">calls the others</text>
</svg>
</figure>

<p class="hp-eyebrow">The idea</p>

## Serve a handler, call it by peer id

The mesh mounts every member's HTTP surface into each peer's own URL namespace. A remote resource
is addressed, and called with your identity, exactly like a local one.

```ts title="provider.ts — a phone, a tab, a process"
// A provider: what this peer serves to the mesh.
const mounts = createMounts();
mounts.provide("/photos", async (req) => {
  const caller = lookupPeer(req); // proven by the transport
  return Response.json(await listPhotos(caller));
});
```

```ts title="consumer.ts — any other member"
// A consumer page: any member, by peer id.
const res = await fetch(`/peers/${peerId}/photos`);
const photos = await res.json();
```

<div class="hp-cards">
<div class="hp-card"><span class="hp-card-icon"><svg class="hp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/></svg></span><p class="hp-card-title">Everything is a fetch()</p><p>One contract, <code>(Request) =&gt; Promise&lt;Response&gt;</code>, from the mount table to the wire. A page calls another peer with its own <code>fetch()</code> through a ServiceWorker edge: no SDK, no client object, no credential plumbing.</p></div>
<div class="hp-card"><span class="hp-card-icon"><svg class="hp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg></span><p class="hp-card-title">Browsers are peers</p><p>A tab or a phone serves HTTP handlers to the mesh as a Node process does. Browsers reach each other over libp2p, through a circuit relay where they cannot accept connections.</p></div>
<div class="hp-card"><span class="hp-card-icon"><svg class="hp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg></span><p class="hp-card-title">Identity is proven, policy is local</p><p>Every ingress rewrites who is calling from what the transport proved. Each target peer verifies the caller's Biscuit token and decides with its own Datalog policy.</p></div>
<div class="hp-card"><span class="hp-card-icon"><svg class="hp-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg></span><p class="hp-card-title">Small, layered libraries</p><p>Only one package knows libp2p. The hub has no transport, so it runs in a tab. Each package's root is isomorphic: Node, workers and pages.</p></div>
</div>

<p class="hp-eyebrow">Architecture</p>

## From a page's fetch() to a peer's handler

Six steps, and only one of them knows libp2p. The hub admits members and mints their tokens; the
relay makes browsers reachable; everything else happens between the two peers.
[The architecture](/docs/architecture/) walks through them.

<ol class="hp-steps">
<li><span><strong>Page code</strong> — <code>fetch(`/peers/${peerId}/photos`)</code> on its own origin</span></li>
<li><span><strong>ServiceWorker edge</strong> — strips any claimed identity, attaches the membership token</span></li>
<li><span><strong>Peer router</strong> — forwards only what originated here</span></li>
<li><span><strong>libp2p</strong> — one duplex per call, through the relay when needed; Noise proves the caller</span></li>
<li><span><strong>Target's ingress</strong> — rewrites the caller from the transport, verifies the token, runs its policy</span></li>
<li><span><strong>Handler</strong> — <code>(Request) =&gt; Promise&lt;Response&gt;</code>, streamed back</span></li>
</ol>

<p class="hp-eyebrow">Live examples</p>

## Run the libraries in this tab

Peers, a hub and their tokens, joined by MessagePorts instead of libp2p: the same code a deployed
mesh runs, with no relay and nothing leaving your browser. Each page shows the module it runs.

<div class="hp-cards">
<a class="hp-card hp-card--link" href="/examples/mesh-over-ports/"><span class="hp-card-eyebrow">01</span><span class="hp-card-title">Two peers, one fetch()</span><span>Alice and Bob serve HTTP handlers to each other over a pair of MessagePorts: the bridge, the mount table and the peer router a deployed mesh runs, with no libp2p, relay or hub.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/access-tokens/"><span class="hp-card-eyebrow">02</span><span class="hp-card-title">Tokens and policy</span><span>A hub mints Biscuit membership tokens; Bob guards his handlers with withAccess and a Datalog policy and verifies every token himself, against the hub's peer id.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/delegation/"><span class="hp-card-eyebrow">03</span><span class="hp-card-title">Narrowing a token</span><span>Alice appends a block of checks to her member token (no hub involved), so it works only at Bob and only for 30 seconds. Bob accepts it; Dave refuses it; widening and tampering fail.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/app-grants/"><span class="hp-card-eyebrow">04</span><span class="hp-card-title">Passing a right to another peer</span><span>Bob's application grants Alice a right in its own Biscuit, sent in Authorization. Alice narrows it to "Carol may read" and hands it to Carol; Bob verifies it and binds it to the proven caller.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/hub-invitation/"><span class="hp-card-eyebrow">05</span><span class="hp-card-title">A hub in a tab, and an invitation</span><span>A hub runs in this tab (it has no transport of its own), mints a single-use invitation shown as a QR code, and admits Alice when she redeems it.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
</div>

### A real mesh, on four origins

The deployed demos form one mesh over `relay.httpeers.net`. Open the hub, then join from another
device by scanning its invitation: [hub.httpeers.net](https://hub.httpeers.net/),
[images.httpeers.net](https://images.httpeers.net/), [app.httpeers.net](https://app.httpeers.net/),
[proxy.httpeers.net](https://proxy.httpeers.net/). [How to try them](/examples/#deployed-demos).

<p class="hp-eyebrow" id="use-cases">Use cases</p>

## What it is for

<div class="hp-cards">
<div class="hp-card"><p class="hp-card-title">Your own app, calling the mesh</p><p>A first-party page calls other members' APIs with <code>fetch()</code>. Data crosses; the target's policy is the boundary.</p></div>
<div class="hp-card"><p class="hp-card-title">Serving your resources</p><p>A tab, a phone or a process serves a gallery, a search index or a local model. You choose what to advertise; your policy gates callers.</p></div>
<div class="hp-card"><p class="hp-card-title">Sharing a local HTTP service</p><p>httpeers-share puts a service running on your machine in front of invited guests, with probes, an invite link and WebSockets over the mesh.</p></div>
<div class="hp-card"><p class="hp-card-title">A peer's app, isolated</p><p>Open another peer's app in a session origin of its own (<code>&lt;random&gt;.p.httpeers.net</code>): its own storage and worker, reaching only that peer at its root.</p></div>
<div class="hp-card"><p class="hp-card-title">Local models for a household or a team</p><p>The hub daemon's LLM appliance serves an OpenAI-compatible API to members; the chat page reaches it over the mesh.</p></div>
<div class="hp-card"><p class="hp-card-title">Tests without a network</p><p>The bridge runs the same mesh logic over MessagePorts, so peers, hubs and policies are tested in one process with no relay.</p></div>
</div>

<p class="hp-eyebrow">Security model</p>

## Data crosses the mesh safely; code does not

The edge calls the mesh with your identity automatically, so any code on your origin inherits that
authority. Mount freely, and run only already-trusted code on the origin that holds the mount; a
peer's app gets an origin of its own. Read [the security model](/docs/security/) before building
on httpeers, and [how tokens are checked](/docs/access/).

<div class="hp-band">

### Start with two peers in one process

```sh
pnpm add @statewalker/httpeers-core \
  @statewalker/httpeers-bridge
```

[Getting started](/docs/) · [The packages](/docs/packages/)

</div>

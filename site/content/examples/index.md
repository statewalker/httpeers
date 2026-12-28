---
title: Examples
description: Live httpeers examples that run in your browser, and the four deployed demo sites that form one mesh.
---

Two kinds. The **live examples** run the libraries in this tab: peers, a hub and their tokens,
joined by MessagePorts instead of libp2p, so they need no relay and nothing leaves your browser.
The **deployed demos** are four sites on four origins that form one real mesh over the relay at
`relay.httpeers.net`.

## Live examples

<div class="hp-cards">
<a class="hp-card hp-card--link" href="/examples/mesh-over-ports/"><span class="hp-card-eyebrow">01 · runs in this tab</span><span class="hp-card-title">Two peers, one fetch()</span><span>Alice and Bob serve HTTP handlers to each other over a pair of MessagePorts: the bridge, the mount table and the peer router a deployed mesh runs, with no libp2p, relay or hub.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/access-tokens/"><span class="hp-card-eyebrow">02 · runs in this tab</span><span class="hp-card-title">Tokens and policy</span><span>A hub mints Biscuit membership tokens; Bob guards his handlers with withAccess and a Datalog policy and verifies every token himself, against the hub's peer id.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/delegation/"><span class="hp-card-eyebrow">03 · runs in this tab</span><span class="hp-card-title">Narrowing a token</span><span>Alice appends a block of checks to her member token (no hub involved), so it works only at Bob and only for 30 seconds. Bob accepts it; Dave refuses it; widening and tampering fail.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/app-grants/"><span class="hp-card-eyebrow">04 · runs in this tab</span><span class="hp-card-title">Passing a right to another peer</span><span>Bob's application grants Alice a right in its own Biscuit, sent in Authorization. Alice narrows it to "Carol may read" and hands it to Carol; Bob verifies it and binds it to the proven caller.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
<a class="hp-card hp-card--link" href="/examples/hub-invitation/"><span class="hp-card-eyebrow">05 · runs in this tab</span><span class="hp-card-title">A hub in a tab, and an invitation</span><span>A hub runs in this tab (it has no transport of its own), mints a single-use invitation shown as a QR code, and admits Alice when she redeems it.</span><span class="hp-card-link" aria-hidden="true">Run it →</span></a>
</div>

### How the examples run

Every live example runs in this tab. Its peers are joined by MessagePorts (`pairedLinks` from
`@statewalker/httpeers-bridge/ports`) instead of libp2p, so it needs no relay and nothing leaves
your browser. Each page shows the whole module its **Run** button runs. In the transcript, `✓`
marks a call that was allowed and `⊘` a call that was refused, as it should be.

### In a deployed mesh

The transport changes and nothing else. `servePeer` from
[httpeers-libp2p](/docs/packages/httpeers-libp2p/) replaces `pairedLinks`, `serveFetchOverLink`
and `createRemoteOverLink`: it serves the same router over libp2p, and calls go through
`peer.call(...)`. The caller is then proven by the Noise handshake instead of asserted by
`pairedLinks`.

The hub example differs: in a deployed mesh a hub in a tab is started with `startBrowserHub` from
`@statewalker/httpeers-member/browser-hub` ([the hub demo](/docs/apps/demos/)), and a Node hub is
[the hub daemon](/docs/apps/hub/). The hub's mounts are the same.

## Deployed demos

Each page is its own build because each must be its own origin: the edge that routes mesh calls
is a ServiceWorker, and a ServiceWorker's scope is an origin. The pages read the relay's address
at runtime from `relay.httpeers.net`. Source and details: [the demo sites](/docs/apps/demos/).

<div class="hp-cards">
<a class="hp-card hp-card--link" href="https://hub.httpeers.net/"><span class="hp-card-title">Hub</span><span class="hp-card-eyebrow">hub.httpeers.net</span><span>Creates the mesh in a browser tab and mints invitations, shown as QR codes. Serves search and a small app at /spa.</span><span class="hp-card-link" aria-hidden="true">Open →</span></a>
<a class="hp-card hp-card--link" href="https://images.httpeers.net/"><span class="hp-card-title">Images</span><span class="hp-card-eyebrow">images.httpeers.net</span><span>A provider: serves a gallery to the mesh. Stock photographs, plus any picture you choose or take with the phone's camera.</span><span class="hp-card-link" aria-hidden="true">Open →</span></a>
<a class="hp-card hp-card--link" href="https://app.httpeers.net/"><span class="hp-card-title">App</span><span class="hp-card-eyebrow">app.httpeers.net</span><span>A consumer: finds providers and calls them with a bare fetch(); opens a peer's app in a session origin of its own.</span><span class="hp-card-link" aria-hidden="true">Open →</span></a>
<a class="hp-card hp-card--link" href="https://proxy.httpeers.net/"><span class="hp-card-title">Proxy</span><span class="hp-card-eyebrow">proxy.httpeers.net</span><span>Exposes an outside origin to the mesh, so members reach it through their own fetch().</span><span class="hp-card-link" aria-hidden="true">Open →</span></a>
</div>

### Try them

1. Open [hub.httpeers.net](https://hub.httpeers.net/) on a computer and keep it open. The tab
   becomes the mesh's hub.
2. Choose **share their own pictures**, create an invitation, and scan its QR code with a phone's
   camera (or open the link in another window). The images page opens, joins, and serves its
   gallery to the mesh; add a picture of your own with the camera or file input.
3. Back on the hub, choose **see what this group shares**, create a second invitation (each lets
   in one page, once) and open its link. The app page finds the images provider and calls it with a
   bare `fetch()`. Its **Open in a
   new session** button opens the hub's app in a fresh `<random>.p.httpeers.net` origin that can
   reach only that peer.
4. Each page's join widget shows how it reaches the hub, `Connected (direct)` or
   `Connected (relay)`, and **Leave this mesh…** forgets the origin's identity.

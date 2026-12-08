---
title: Getting started
description: Install httpeers, serve a FetchHandler to another peer, and join a mesh from Node or a browser page.
---

httpeers is a set of small libraries with one contract running through all of them:
`FetchHandler = (Request) => Promise<Response>`. A mount table routes it, a peer serves it over
libp2p, and an edge lets a page reach it through its own `fetch()`. You can start at the bottom,
with two peers in one process, and add the transport, the hub and the browser edge as you need
them.

Before building on it, read the [security model](/docs/security/): the mesh mounts every peer's
HTTP surface into your origin and calls it with your identity automatically, so _data_ crosses
that boundary safely but _code_ does not.

## 1. Two peers, no network

`@statewalker/httpeers-bridge` carries HTTP over any duplex. Its `./ports` entry joins two peers
back to back over `MessageChannel`, which is enough to write and test mesh logic with no relay,
hub or WebRTC. It runs in Node, workers and browsers.

```sh title="terminal"
pnpm add @statewalker/httpeers-core @statewalker/httpeers-bridge
```

```ts title="first-mesh.ts"
import { createRemoteOverLink, serveFetchOverLink } from "@statewalker/httpeers-bridge";
import { pairedLinks } from "@statewalker/httpeers-bridge/ports";
import { createMounts, createPeerRouter, lookupPeer } from "@statewalker/httpeers-core";

// What Bob serves: a mount table of FetchHandlers, (Request) => Promise<Response>.
const mounts = createMounts();
mounts.provide("/hello", async (req) => new Response(`hello, ${String(lookupPeer(req))}`));

// Any two peer ids: pairedLinks asserts them, libp2p would prove them.
const alice = `12D3KooW${"A".repeat(44)}`;
const bob = `12D3KooW${"B".repeat(44)}`;

const [linkA, linkB] = pairedLinks(alice, bob); // joined over MessageChannel
const stop = await serveFetchOverLink({
  link: linkB,
  dispatch: createPeerRouter({
    selfPeerId: bob,
    mounts,
    remote: async () => new Response(null, { status: 403 }),
  }),
});

const call = createRemoteOverLink({ link: linkA });
const res = await call(bob, new Request("http://peer.local/hello"));
await res.text(); // "hello, <alice's peer id>"
await stop();
```

Run it now: the [two-peers example](/examples/mesh-over-ports/) does exactly this in your tab.

## 2. Put a peer on the wire

[httpeers-libp2p](/docs/packages/httpeers-libp2p/) is the only package that knows libp2p.
`servePeer` puts the same mount table on a libp2p node, and the caller's identity comes from the
Noise handshake instead of an assertion.

```ts title="node-peer.ts"
import { createMounts } from "@statewalker/httpeers-core";
import { createNode, generateKey, servePeer } from "@statewalker/httpeers-libp2p";
import { nodeTransports } from "@statewalker/httpeers-libp2p/node";

const node = await createNode({
  privateKey: await generateKey(),
  transports: nodeTransports(),
  listen: ["/ip4/0.0.0.0/tcp/0"],
});
const mounts = createMounts();
// guard: e.g. withAccess(...), see the access control page
const peer = await servePeer({ node, mounts, access: guard });

const res = await peer.call(otherPeerId, new Request("http://peer.local/hello"));
```

## 3. Join a mesh

A mesh has a **hub** that mints invitations and membership tokens
([httpeers-hub](/docs/packages/httpeers-hub/)), and **members** that redeem an invitation, keep
their link to the hub, advertise, discover and call each other
([httpeers-member](/docs/packages/httpeers-member/)). [Joining a mesh](/docs/membership/)
explains the invitation and the heartbeat. A Node member:

```ts title="member.ts"
import { startMember } from "@statewalker/httpeers-member";
import { nodePlatform } from "@statewalker/httpeers-member/node";

const member = await startMember({
  key: "peers",
  mounts,                        // what this peer serves
  rules,                         // the mesh's RuleSet
  config: { relayAddrs, hubPeerId },
  platform: nodePlatform,
  invitationId,                  // omit to resume an existing membership
});

await member.fetch(new Request(`http://local/peers/${otherPeer}/hello`));
member.hubLink();                // "direct" | "relay"
```

In a page, `createSession` runs the same lifecycle and also mounts a ServiceWorker edge, so
ordinary page code calls other members with a bare `fetch()`. The join widget every demo page
shares is [httpeers-join](/docs/packages/httpeers-join/).

```ts title="page.ts"
import { createSession } from "@statewalker/httpeers-member/browser";

const session = createSession({
  key: "peers",
  mounts,
  rules,
  onChange: (state) => render(state),
});
await session.start();           // resumes, or waits for an invitation
await session.join(pastedText);  // a join blob, a bare invitation id, or a join URL

// From then on, ordinary page code reaches any member through the ServiceWorker edge:
const res = await fetch(`/peers/${peerId}/hello`);
```

Who may call what is decided by each target peer, with Biscuit tokens and a Datalog policy
([httpeers-access](/docs/packages/httpeers-access/)), explained in
[access control](/docs/access/); see the [tokens example](/examples/access-tokens/) and the
[invitation example](/examples/hub-invitation/).

## 4. The services a mesh needs

Browser peers cannot accept inbound connections, so they reserve a slot on a circuit relay.
httpeers runs one at `relay.httpeers.net`, with a static-site host for `*.httpeers.net` and the
session shell for `*.p.httpeers.net`. Each is a container image built from `apps/`; the
[deployment runbook](/docs/deploy/) describes the production host, httpeers.net, and the
[relay's README](/docs/apps/relay/) how to run one on your machine.

## From source

Node 22 or newer (CI uses 24) and pnpm 10 through corepack:

```sh title="terminal"
corepack enable
pnpm install
pnpm build        # every package and app
pnpm test         # real ports, real libp2p nodes
```

Next: [the architecture](/docs/architecture/), or the [live examples](/examples/).

---
title: Packages
description: The httpeers libraries on npm, from the handler contract at the bottom to the join widget at the top, and which layer each one sits on.
---

httpeers is a set of small libraries, published to npm under `@statewalker/*`. One contract runs
through all of them: `FetchHandler = (Request) => Promise<Response>`. Only `httpeers-libp2p` knows
libp2p. A package depends only on packages in a lower layer, so you can start at layer 0 and add
the rest as you need it.

| Package | What it is | Layer |
| --- | --- | --- |
| [`@statewalker/httpeers-core`](/docs/packages/httpeers-core/) | The handler contract, the mount router, the identity and token headers. No dependencies. | 0 |
| [`@statewalker/httpeers-person`](/docs/packages/httpeers-person/) | Person keys, the statements they sign, and the link code two devices show. No dependencies. | 0 |
| [`@statewalker/webrun-biscuit`](https://github.com/statewalker/webrun-capabilities/tree/main/packages/webrun-biscuit) | Biscuit tokens in pure TypeScript: codec, signatures, Datalog, authorizer. Not part of httpeers: it lives in [statewalker/webrun-capabilities](https://github.com/statewalker/webrun-capabilities/tree/main/packages). | 0 |
| [`@statewalker/httpeers-qr`](/docs/packages/httpeers-qr/) | Invitations as QR codes: pure encode and decode, plus a browser camera scanner. | 0 |
| [`@statewalker/httpeers-access`](/docs/packages/httpeers-access/) | Who is calling, and may they: Biscuit tokens, Datalog policy, revocation, one middleware (`withAccess`). | 1 |
| [`@statewalker/httpeers-bridge`](/docs/packages/httpeers-bridge/) | HTTP over any duplex, both directions, with no transport in it. `./ports` runs a mesh over `MessageChannel`. | 1 |
| [`@statewalker/httpeers-ghost`](/docs/packages/httpeers-ghost/) | A remote peer's app rendered as a page that can reach only that peer. | 1 |
| [`@statewalker/httpeers-hub`](/docs/packages/httpeers-hub/) | Invitations, membership tokens and the registries. No transport, so a hub can run in a tab. | 2 |
| [`@statewalker/httpeers-libp2p`](/docs/packages/httpeers-libp2p/) | The transport: nodes, identity, relay reservations, `servePeer`. | 2 |
| [`@statewalker/httpeers-member`](/docs/packages/httpeers-member/) | Everything a participant does: `startMember`, the session, the ServiceWorker edge, the gateway. | 3 |
| [`@statewalker/httpeers-join`](/docs/packages/httpeers-join/) | The join-the-mesh widget every page shares, in plain DOM. | 4 |
| [`@statewalker/httpeers-share`](/docs/packages/httpeers-share/) | Sharing a local HTTP service with a mesh's members: policy, probes, invite links, WebSockets over the mesh. | 4 |

To start with two peers in one process, install the bottom two:

```sh title="terminal"
pnpm add @statewalker/httpeers-core @statewalker/httpeers-bridge
```

[Getting started](/docs/) walks from there to a peer on the wire and a page in the mesh. The
services the mesh runs on (the relay, the sites host, the hub daemon) are [the apps](/docs/apps/).

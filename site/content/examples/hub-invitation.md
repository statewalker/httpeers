---
title: "A hub in a tab, and an invitation"
description: "A hub runs in this tab (it has no transport of its own), mints a single-use invitation shown as a QR code, and admits Alice when she redeems it."
---

<p class="hp-eyebrow">Live example 5 of 5</p>

A hub runs in this tab (it has no transport of its own), mints a single-use invitation shown as a QR code, and admits Alice when she redeems it.

## Run it

Press **Run** to run the module below in this tab. Nothing leaves your browser: the peers are
joined by MessagePorts instead of libp2p.

```js cell hidden
import { runExample } from "@site/lib/runner.ts";
import { run } from "@site/lib/examples/hub-invitation.ts";
```

```js cell run
const result = await runExample(run);
display(result.element);
if (result.error) throw result.error;
```

## What to look for

- A stranger cannot read the mesh view.
- Redeeming the invitation makes Alice a member and gives her a token; replaying it is refused.
- With her token, Alice reads /.well-known/mesh and sees herself in it.

## Concepts: read more

- [Joining a mesh: invitations and membership](/docs/membership/)
- [Access control: revocation and expiry](/docs/access/#revocation)
- [httpeers-hub](/docs/packages/httpeers-hub/)
- [httpeers-qr](/docs/packages/httpeers-qr/)

## The code

This is the whole module the button runs
([on GitHub](https://github.com/statewalker/httpeers/blob/HEAD/site/lib/examples/hub-invitation.ts)).
It imports the packages as any application would:

- [`@statewalker/httpeers-hub`](/docs/packages/httpeers-hub/)
- [`@statewalker/httpeers-qr`](/docs/packages/httpeers-qr/)
- [`@statewalker/httpeers-access`](/docs/packages/httpeers-access/)
- [`@statewalker/httpeers-bridge`](/docs/packages/httpeers-bridge/)

```ts src="site/lib/examples/hub-invitation.ts"
```

In a deployed mesh the only line that changes is where the link comes from: `servePeer` from
[httpeers-libp2p](/docs/packages/httpeers-libp2p/) serves the same router over libp2p, with the
caller proven by the Noise handshake instead of asserted by `pairedLinks`.

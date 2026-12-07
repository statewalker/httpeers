---
title: "Passing a right to another peer"
description: "Bob's application grants Alice a right in its own Biscuit, sent in Authorization. Alice narrows it to \"Carol may read\" and hands it to Carol; Bob verifies it and binds it to the proven caller."
---

<p class="hp-eyebrow">Live example 4 of 5</p>

Bob's application grants Alice a right in its own Biscuit, sent in Authorization. Alice narrows it to "Carol may read" and hands it to Carol; Bob verifies it and binds it to the proven caller.

## Run it

Press **Run** to run the module below in this tab. Nothing leaves your browser: the peers are
joined by MessagePorts instead of libp2p.

```js cell hidden
import { runExample } from "@site/lib/runner.ts";
import { run } from "@site/lib/examples/app-grants.ts";
```

```js cell run
const result = await runExample(run);
display(result.element);
if (result.error) throw result.error;
```

## What to look for

- Carol reads the report with the grant Alice narrowed for her; the PUT that Alice removed is refused.
- The copy Alice narrowed names its holder: presented by Alice instead of Carol, it is refused. Alice's own grant names none, so it works in anyone's hands: a bearer token, kept to one hour.
- A changed byte breaks the signature chain; without a membership token the mesh refuses before the application looks.

## Concepts: read more

- [Access control: rights an application passes on](/docs/access/#application-grants)
- [Access control: attenuation](/docs/access/#attenuation)
- [Architecture: the two headers](/docs/architecture/#headers)
- [The security model](/docs/security/)

## The code

This is the whole module the button runs
([on GitHub](https://github.com/statewalker/httpeers/blob/HEAD/site/lib/examples/app-grants.ts)).
It imports the packages as any application would:

- [`@statewalker/webrun-biscuit`](/docs/packages/webrun-biscuit/)
- [`@statewalker/httpeers-access`](/docs/packages/httpeers-access/)
- [`@statewalker/httpeers-core`](/docs/packages/httpeers-core/)
- [`@statewalker/httpeers-bridge`](/docs/packages/httpeers-bridge/)

```ts src="site/lib/examples/app-grants.ts"
```

In a deployed mesh the only line that changes is where the link comes from: `servePeer` from
[httpeers-libp2p](/docs/packages/httpeers-libp2p/) serves the same router over libp2p, with the
caller proven by the Noise handshake instead of asserted by `pairedLinks`.

Next: [A hub in a tab, and an invitation](/examples/hub-invitation/).

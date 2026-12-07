---
title: "Tokens and policy"
description: "A hub mints Biscuit membership tokens; Bob guards his handlers with withAccess and a Datalog policy and verifies every token himself, against the hub's peer id."
---

<p class="hp-eyebrow">Live example 2 of 5</p>

A hub mints Biscuit membership tokens; Bob guards his handlers with withAccess and a Datalog policy and verifies every token himself, against the hub's peer id.

## Run it

Press **Run** to run the module below in this tab. Nothing leaves your browser: the peers are
joined by MessagePorts instead of libp2p.

```js cell hidden
import { runExample } from "@site/lib/runner.ts";
import { run } from "@site/lib/examples/access-tokens.ts";
```

```js cell run
const result = await runExample(run);
display(result.element);
if (result.error) throw result.error;
```

## What to look for

- No token: refused. A member token reads /data; only an admin token reaches /admin.
- A token is bound to the peer it was minted for: Carol's token in Alice's hands is refused.
- A token signed by another mesh's hub is refused.

## Concepts: read more

- [Access control: Biscuit tokens](/docs/access/#tokens)
- [Access control: the Datalog policy](/docs/access/#policy)
- [Access control: a token is bound to its peer](/docs/access/#binding)
- [The security model](/docs/security/)

## The code

This is the whole module the button runs
([on GitHub](https://github.com/statewalker/httpeers/blob/HEAD/site/lib/examples/access-tokens.ts)).
It imports the packages as any application would:

- [`@statewalker/httpeers-access`](/docs/packages/httpeers-access/)
- [`@statewalker/httpeers-core`](/docs/packages/httpeers-core/)
- [`@statewalker/httpeers-bridge`](/docs/packages/httpeers-bridge/)

```ts src="site/lib/examples/access-tokens.ts"
```

In a deployed mesh the only line that changes is where the link comes from: `servePeer` from
[httpeers-libp2p](/docs/packages/httpeers-libp2p/) serves the same router over libp2p, with the
caller proven by the Noise handshake instead of asserted by `pairedLinks`.

Next: [Narrowing a token](/examples/delegation/).

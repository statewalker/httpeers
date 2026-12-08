---
title: "Two peers, one fetch()"
description: "Alice and Bob serve HTTP handlers to each other over a pair of MessagePorts: the bridge, the mount table and the peer router a deployed mesh runs, with no libp2p, relay or hub."
---

<p class="hp-eyebrow hp-example-page">Live example 1 of 5</p>

Alice and Bob serve HTTP handlers to each other over a pair of MessagePorts: the bridge, the mount table and the peer router a deployed mesh runs, with no libp2p, relay or hub.

## Run it

Press **Run** to run the module below ([how the examples run](/examples/#how-the-examples-run)).

```js cell hidden
import { runExample } from "@site/lib/runner.ts";
import { run } from "@site/lib/examples/mesh-over-ports.ts";
```

```js cell run
const result = await runExample(run);
display(result.element);
if (result.error) throw result.error;
```

## What to look for

- Requests and responses in both directions, bodies included.
- The caller's identity is what the link proved: a forged x-httpeers-peer header is overwritten on arrival.
- An unknown path is a 404 from the mount table, not a hang.

## Concepts: read more

- [Architecture: the request path](/docs/architecture/#request-path)
- [Architecture: two headers carry the security](/docs/architecture/#headers)
- [httpeers-bridge: fetch over any duplex](/docs/packages/httpeers-bridge/)
- [httpeers-core: mounts, router, headers](/docs/packages/httpeers-core/)

## The code

This is the whole module the button runs
([on GitHub](https://github.com/statewalker/httpeers/blob/HEAD/site/lib/examples/mesh-over-ports.ts)).
It imports the packages as any application would:

- [`@statewalker/httpeers-core`](/docs/packages/httpeers-core/)
- [`@statewalker/httpeers-bridge`](/docs/packages/httpeers-bridge/)

```ts src="site/lib/examples/mesh-over-ports.ts" wrap
```

[What changes in a deployed mesh](/examples/#in-a-deployed-mesh).

Next: [Tokens and policy](/examples/access-tokens/).

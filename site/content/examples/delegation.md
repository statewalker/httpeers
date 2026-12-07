---
title: "Narrowing a token"
description: "Alice appends a block of checks to her member token (no hub involved), so it works only at Bob and only for 30 seconds. Bob accepts it; Dave refuses it; widening and tampering fail."
---

<p class="hp-eyebrow">Live example 3 of 5</p>

Alice appends a block of checks to her member token (no hub involved), so it works only at Bob and only for 30 seconds. Bob accepts it; Dave refuses it; widening and tampering fail.

## Run it

Press **Run** to run the module below in this tab. Nothing leaves your browser: the peers are
joined by MessagePorts instead of libp2p.

```js cell hidden
import { runExample } from "@site/lib/runner.ts";
import { run } from "@site/lib/examples/delegation.ts";
```

```js cell run
const result = await runExample(run);
display(result.element);
if (result.error) throw result.error;
```

## What to look for

- The narrowed token is accepted where its checks hold (Bob) and refused where they do not (Dave).
- An appended role("admin") grants nothing: a block can only add checks.
- A token with one altered character fails its signature; the same token sent by Carol fails the peer binding.

## Concepts: read more

- [Access control: attenuation](/docs/access/#attenuation)
- [Access control: passing a right to another peer](/docs/access/#passing)
- [Access control: a token is bound to its peer](/docs/access/#binding)
- [The security model](/docs/security/)

## The code

This is the whole module the button runs
([on GitHub](https://github.com/statewalker/httpeers/blob/HEAD/site/lib/examples/delegation.ts)).
It imports the packages as any application would:

- [`@statewalker/webrun-biscuit`](/docs/packages/webrun-biscuit/)
- [`@statewalker/httpeers-access`](/docs/packages/httpeers-access/)
- [`@statewalker/httpeers-core`](/docs/packages/httpeers-core/)
- [`@statewalker/httpeers-bridge`](/docs/packages/httpeers-bridge/)

```ts src="site/lib/examples/delegation.ts"
```

In a deployed mesh the only line that changes is where the link comes from: `servePeer` from
[httpeers-libp2p](/docs/packages/httpeers-libp2p/) serves the same router over libp2p, with the
caller proven by the Noise handshake instead of asserted by `pairedLinks`.

Next: [Passing a right to another peer](/examples/app-grants/).

---
title: "Narrowing a token"
description: "Alice appends a block of checks to her member token (no hub involved), so it works only at Bob and only for 30 seconds. Bob accepts it; Dave refuses it; widening and tampering fail."
---

<p class="hp-eyebrow hp-example-page">Live example 3 of 5</p>

Alice appends a block of checks to her member token (no hub involved), so it works only at Bob and only for 30 seconds. Bob accepts it; Dave refuses it; widening and tampering fail.

## Run it

Press **Run** to run the module below ([how the examples run](/examples/#how-the-examples-run)).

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

- [`@statewalker/webrun-biscuit`](https://github.com/statewalker/webrun-capabilities/tree/main/packages/webrun-biscuit)
- [`@statewalker/httpeers-access`](/docs/packages/httpeers-access/)
- [`@statewalker/httpeers-core`](/docs/packages/httpeers-core/)
- [`@statewalker/httpeers-bridge`](/docs/packages/httpeers-bridge/)

```ts src="site/lib/examples/delegation.ts" wrap
```

[What changes in a deployed mesh](/examples/#in-a-deployed-mesh).

Next: [Passing a right to another peer](/examples/app-grants/).

---
title: "Tokens and policy"
description: "A hub mints Biscuit membership tokens; Bob guards his handlers with withAccess and a Datalog policy and verifies every token himself, against the hub's peer id."
---

<p class="hp-eyebrow hp-example-page">Live example 2 of 5</p>

A hub mints Biscuit membership tokens; Bob guards his handlers with withAccess and a Datalog policy and verifies every token himself, against the hub's peer id.

## Run it

Press **Run** to run the module below ([how the examples run](/examples/#how-the-examples-run)).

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

```ts src="site/lib/examples/access-tokens.ts" wrap
```

[What changes in a deployed mesh](/examples/#in-a-deployed-mesh).

Next: [Narrowing a token](/examples/delegation/).

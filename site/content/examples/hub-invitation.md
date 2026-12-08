---
title: "A hub in a tab, and an invitation"
description: "A hub runs in this tab (it has no transport of its own), mints a single-use invitation shown as a QR code, and admits Alice when she redeems it."
---

<p class="hp-eyebrow hp-example-page">Live example 5 of 5</p>

A hub runs in this tab (it has no transport of its own), mints a single-use invitation shown as a QR code, and admits Alice when she redeems it.

## Run it

Press **Run** to run the module below ([how the examples run](/examples/#how-the-examples-run)).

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
- [`@statewalker/httpeers-core`](/docs/packages/httpeers-core/)

```ts src="site/lib/examples/hub-invitation.ts" wrap
```

[What changes in a deployed mesh](/examples/#in-a-deployed-mesh).

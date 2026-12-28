---
title: Joining a mesh
description: "How a peer becomes a member of an httpeers mesh: a single-use invitation, redeemed at the hub over a proven connection, a membership token, and a heartbeat that keeps it fresh."
---

A mesh is named by its hub's peer id, and the hub alone says who belongs to it. A peer joins by
redeeming an **invitation**; from then on it holds a **membership token** that every other peer
can verify on its own ([access control](/docs/access/)). The hub is a mount table with no
transport of its own, so the same code runs as a Node daemon or in a browser tab:
[httpeers-hub](/docs/packages/httpeers-hub/).

<a id="invitation"></a>

## An invitation is a single-use bearer credential

Whoever holds an invitation id can become a member, with the roles the invitation names. So the
id is 128 bits from the platform's CSPRNG, it expires, and redeeming it spends it: the second
redemption is refused with `already-redeemed`. The roles are checked against the rule set when
the invitation is created, so an unknown role throws instead of minting a member nobody's policy
recognises. Unredeemed invitations are part of the hub's persisted snapshot and survive a
restart.

```ts title="a hub and an invitation"
import { createHub, memoryStorage } from "@statewalker/httpeers-hub";
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";
import { qrSvg } from "@statewalker/httpeers-qr";

const signer = await generateSigner();     // signer.mesh: the hub's peer id, the mesh's name
const hub = await createHub({
  selfPeerId: signer.mesh,
  policies: rules,                         // a RuleSet: also the registry of valid roles
  storage: memoryStorage(),                // filesStorage / fileStorage / idbStorage to persist
  mintToken: async (sub, roles) => mintToken({ signer, sub, roles, ttlMs: 5 * 60_000 }),
});

const { id } = await hub.invitations.create(["member"], 10 * 60_000);
const svg = qrSvg(joinLink);               // a link carrying the invitation, as a QR code
```

The invitation reaches the new member out of band: a link, a pasted text, or a QR code
([httpeers-qr](/docs/packages/httpeers-qr/)). When the hub is itself a browser tab, its peer id
cannot be known in advance, so the page hands out a _join blob_: the hub's peer id, the relay
addresses and a fresh invitation id, as one base64url string in a link
(`#join=`, or `?join=`: a fragment is not sent to the page's server). The
[join widget](/docs/packages/httpeers-join/) takes a link, a blob or a bare id, or scans a QR
code.

<a id="redeem"></a>

## Redeeming needs a proven peer, and no token yet

The new member calls the hub over the mesh. The request carries no token, since there is none
yet, so the hub's guard lets exactly two routes through as _bootstrap_
(`usesTransportIdentity()`): the invitation and the presence write. They still need a peer the
transport proved; a bootstrap request with no proven peer is a 401. The hub records the proven
peer id as a member and mints its first token:

```txt title="the invitation endpoint"
POST /.well-known/invite   {"id": "<invitation id>"}
→ 200 {"token": "<Biscuit>", "mesh": "<hub peer id>", "roles": ["member"]}
→ 403 {"error": "invitation already-redeemed"}   // or: not-found, expired
```

The token's subject is the peer that redeemed the invitation, taken from the connection, never
from the request body, so a member cannot redeem an invitation on someone else's behalf.

<a id="heartbeat"></a>

## Presence is a heartbeat, and each beat renews the token

A member posts its presence to the hub on a timer. Each heartbeat returns a freshly minted token
with the member's current roles, and the versions of the mesh view, the revocation list and the
rules, so the member fetches each only when it changed. A member that stops beating is swept from
the mesh view within one TTL, its advertisements with it.

```txt title="the presence endpoint"
POST /.well-known/presence  {"seq": 7, "addrs": [...], "advertisements": [...]}
→ 200 {"token": "<fresh Biscuit>",
       "versions": {"mesh": 12, "policy": 3, "rules": 1},
       "ttl": <presence TTL ms>}
```

With a token, a member reads `/.well-known/mesh` (who is present, and what they advertise),
`/.well-known/rules` and `/.well-known/revocations`. The hub enforces them through the same
`withAccess` as any peer.

<a id="leaving"></a>

## Removing a member takes two writes

`hub.members.setRoles` changes the record, but the member still holds a token that states its
old roles until it expires. `hub.revocations.changeRoles` makes every token minted before the
change stop verifying at every peer that has pulled the list, so the new roles apply from the
member's next heartbeat; empty roles remove it. How peers apply the list:
[revocation and expiry](/docs/access/#revocation).

<a id="examples"></a>

## See it run

[A hub in a tab, and an invitation](/examples/hub-invitation/): a hub mints an invitation shown
as a QR code, Alice redeems it and reads the mesh view with her token, and Bob's replay of the
same invitation is refused. The [deployed demos](/examples/#deployed-demos) do the same across
devices, over the relay.

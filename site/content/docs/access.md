---
title: Access control
description: "How a peer decides who may call it: Biscuit membership tokens verified against the hub's peer id, a Datalog policy held by each peer, attenuation, peer binding, revocation and expiry."
---

Every peer decides for itself who may call it. A **hub** signs membership tokens; the peer being
called verifies the token, binds it to the caller the transport proved, and evaluates its _own_
policy. No server is asked at request time. This page describes what
[httpeers-access](/docs/packages/httpeers-access/) and
[webrun-biscuit](https://github.com/statewalker/webrun-capabilities/tree/main/packages/webrun-biscuit) implement, and says plainly what they do not.

<a id="tokens"></a>

## A membership token is a Biscuit, verified with the hub's public key

A token is a [Biscuit](https://www.biscuitsec.org/): a chain of signed blocks whose content is
Datalog facts and checks, serialised as URL-safe base64. The first block, the _authority_ block,
is signed with the hub's Ed25519 key. Verification needs only the matching public key, so there
is no shared secret: a peer that verifies tokens cannot mint them.

The public key comes from the mesh's name. A mesh is named by its hub's libp2p peer id, and an
Ed25519 peer id contains its public key, so `verifyToken` recovers the key by parsing the id
(`selfCertifyingKeys`). No key directory, no fetch. An RSA peer id hashes its key; nothing can be
recovered from it, and its tokens are refused (`issuer-not-ed25519`).

```ts title="hub side: @statewalker/httpeers-access/issuer"
import { generateSigner, mintToken } from "@statewalker/httpeers-access/issuer";

// hub.mesh is the hub's peer id: the mesh's name
const hub = await generateSigner();
const token = await mintToken({
  signer: hub,
  sub: alicePeerId,                          // the member the token is for
  roles: ["member"],
  ttlMs: 10 * 60_000,
  // audience: [bobPeerId],                  // optional: the peers it may be presented to
});
```

`mintToken` writes one authority block. Every value is bound as a Datalog parameter, never
spliced into the source, so a role named `"); role("admin` is just a role with an odd name:

```txt title="the authority block mintToken writes"
mesh("<hub peer id>"); subject("<alice>"); bound("<alice>");
role("member"); issued_at(<ms>); expires_at(<ms>);
audience_unrestricted(true);                 // or: audience("<peer>"); ...
check if bound($k), connection_peer($k);     // only over a connection that proved <alice>
check if mesh($m), root_mesh($m);            // only in the mesh whose key verified it
check if audience_unrestricted(true);        // or: check if audience($k), self_peer($k);
check if time_ms($t), $t < <expires ms>;
```

The verifying side is a separate entry point: a member imports `@statewalker/httpeers-access`
and never pulls minting into its bundle; a hub imports `./issuer`.

<a id="policy"></a>

## The token states facts; the called peer states its policy

Two Datalog evaluations decide a request, and they are kept apart on purpose.

1. **Verification** (`verifyToken`). The peer checks the signature chain, then asserts only facts
   it knows itself, never anything read from the token:

```txt title="what the verifier asserts"
connection_peer("<the peer the transport proved>");
self_peer("<this peer's own id>");          // when withAccess is given selfPeer
root_mesh("<the mesh this peer expects>");
time_ms(<this peer's clock>);
allow if true;                              // no policy here: the token's checks decide
```

The token's own checks run against those facts. A failed check refuses the token with a stable
`reason`: `peer-binding`, `audience`, `expired`, `mesh-mismatch`, `signature`, or
`unsatisfied-constraint` for a check the verifier cannot satisfy (an unknown predicate denies).
Evaluation is bounded (`LIMITS`: 5,000 facts, 200 iterations, 1 s), so a pathological token
denies rather than stalling the peer.

2. **Policy** (`withPolicy`, inside `withAccess`). From the verified claims the peer takes the
   `role` facts, adds its own `operation`, `resource`, `time_ms`, `self_peer` and
   `connection_peer`, derives `capability` facts with its `RuleSet`, and runs its policies, `deny`
   before `allow`.

```ts title="a peer's guard"
import { access, ruleSet, withAccess } from "@statewalker/httpeers-access";
import { ANONYMOUS, lookupPeer } from "@statewalker/httpeers-core";

const rules = ruleSet({
  version: 1,
  rules: [
    'capability("app:read")  <- role("member");',
    'capability("app:write") <- role("admin");',
    'role("member")          <- role("admin");',
  ],
  policies: [
    'allow if capability("app:read"), resource($r), $r.starts_with("/data");',
    'allow if capability("app:write"), resource($r), $r.starts_with("/admin");',
  ],
});

const guard = withAccess({
  issuer: hubPeerId,                         // whose tokens are accepted
  rules,
  selfPeer: myPeerId,
  provenPeer: (req) => lookupPeer(req) ?? ANONYMOUS,
});
// inside a handler: access(req)?.claims, access(req)?.capabilities()
```

The rule set is built locally and never fetched, so nothing remote can widen a decision. There is
no default one. `ruleSet()` refuses to build a policy that could never match (a predicate nothing
asserts, a capability no rule derives) and lists every problem, because a policy that silently
denies everyone looks exactly like one that works. A request with no token, or one the caller can
fix by presenting a fresh token over the right connection (`expired`, `malformed-token`,
`peer-binding`), is a `401`. Every other refusal is a `403`, including a valid token that lacks
the capability.

The token travels in `x-httpeers-token`, never in `Authorization`, which stays the application's
([the two headers](/docs/architecture/#headers)).

<a id="attenuation"></a>

## Attenuation: a holder can narrow a token, never widen it

Biscuit lets whoever holds a token append a block, signed with a key that travels inside the
token, without the hub. `webrun-biscuit` implements it (`Biscuit.attenuate`, and `seal()` to
forbid further blocks). An appended block can add **checks**, and every check of every block must
pass. It cannot add **rights**. The authority block's checks, and the claims `verifyToken` reads
back, see only the authority block's facts and the verifier's. An appended `role("admin")` or
`audience("elsewhere")` is invisible to them.

```ts title="narrowing a token"
import { Biscuit } from "@statewalker/webrun-biscuit";

// Alice, holding her token: no hub, no key of the hub's.
const narrowed = Biscuit.fromBase64(token)
  .attenuate("check if self_peer({bob}); check if time_ms($t), $t < {until};", {
    params: { bob: bobPeerId, until: Date.now() + 30_000 },
  })
  .toBase64();
```

What an appended check can usefully constrain is limited by what the verifier asserts:
`self_peer` (which peer accepts it), `time_ms` (a shorter life) and `connection_peer`. The
policy's `resource` and `operation` facts are not asserted during verification, so a block that
checks a path (`check if resource("/data")`) fails everywhere: the token is refused outright, not
narrowed to that path. Narrowing a token to a path or a method is **not supported** today.

<a id="passing"></a>

## Passing a right to another peer, and checking it there

A token is presented with each request, and the receiving peer checks it on arrival. Alice can
narrow her token and send it to Bob: Bob verifies the chain against the hub's peer id, asserts
his own facts, and accepts the token only if every check, Alice's included, holds for him. The
same token sent to Dave fails Alice's `self_peer` check there. The
[narrowing example](/examples/delegation/) runs exactly that, plus a widening attempt and a
tampered token.

What is **not supported** is handing a right to a different holder. The authority block binds the
token to its subject (next section), and an appended block cannot change the subject, so Alice
cannot give Carol a token Carol can use. Delegation to another member is listed under _Not
implemented_ in httpeers-access; Carol needs a token of her own from the hub.

<a id="application-grants"></a>

### Rights an application passes on

Rights inside an application can travel. `Authorization` passes through the mesh untouched
([the two headers](/docs/architecture/#headers)), so an application can sign its own Biscuits
with its own key and its own vocabulary. Alice attenuates the grant Bob's application gave her,
for example to `check if operation("GET"); check if caller("<carol>");`, and hands it to Carol by
any channel. Bob's handler verifies it against the application's public key and asserts the
caller the transport proved (`lookupPeer`), which lets a block bind the right to a peer: because
of Alice's `check if caller(…)`, Carol may read, may not write, and Alice cannot use Carol's copy.
The membership token still decides whether Carol may reach Bob at all; the application token
decides what she may do there.

**The grant Alice received is a bearer token.** It names no holder, because a holder check in it
would also bind every copy Alice hands on (each block's checks must all hold). Whoever obtains it
may use it, so give it a short life (`check if time_ms($t), $t < …`, with the handler asserting
`time_ms`) and add a caller check in every block that passes it on. The
[application grant example](/examples/app-grants/) runs exactly that. Verifying the grant is the
handler's code, not httpeers-access's: the library checks membership only.

The hub can also restrict a token to named peers when it mints it (`audience`). That restriction
sits in the signed authority block and is evaluated by the destination against its own
`self_peer`, so a peer that is not in the audience refuses however the request reached it. The
hub's invitation and heartbeat endpoints mint unrestricted tokens today.

<a id="binding"></a>

## A token is bound to its peer: Carol's token in Alice's hands is refused

The authority block says `bound("<sub>")` and `check if bound($k), connection_peer($k)`. The
verifier asserts `connection_peer` from what the _transport_ proved about the other end (the
Noise handshake in libp2p; the link itself in the in-tab examples), never from a header or the
token. So when Alice presents Carol's token, `connection_peer` is Alice, the check fails, and the
request is refused with `peer-binding` (401). A stolen token is useless to anyone but its subject,
and the check lives in the token, so it holds even at a verifier that forgot to compare the two
itself. A request with no proven peer asserts no `connection_peer` at all and fails the same way.

<a id="revocation"></a>

## Expiry is in the token; revocation is a list each peer pulls

**Expiry.** Every token carries `check if time_ms($t), $t < <exp>` with the bound inlined,
evaluated against the verifying peer's clock. Members do not hold long-lived tokens: each
presence heartbeat to the hub (`POST /.well-known/presence`) returns a freshly minted one.

**Revocation.** A token states its roles until it expires, so removing or demoting a member takes
a revocation entry: `hub.revocations.changeRoles(peerId, roles)` (empty roles removes the
member). The hub publishes the list at `/.well-known/revocations`; each member pulls it when the
heartbeat reports a new policy version and keeps it in a `RevocationCache`. A token minted before
the change (`iat < changedAt`, both hub timestamps, so no clock synchronisation is needed) is
refused: _membership revoked_, or _roles changed; obtain a fresh token_. A demoted member's next
heartbeat brings a token with the reduced roles.

The cache is never consulted over the network on a request. If it has not been refreshed within
its `maxStalenessMs` (60 s in httpeers-member), the peer refuses every token rather than guess. A
stream that is already open is cut by `guardStream` when its caller is revoked.

<a id="unsupported"></a>

## What is not implemented

- Delegation of membership to a different holder (above): a token always names, and is bound to,
  one subject. An application can pass its own rights on ([above](#application-grants)).
- Attenuation by path or method: the verifier does not assert `resource` or `operation`.
- Audience by class (`audience_class`): nothing produces the facts it would check, so such a
  token is refused.
- Key rotation with an issuer directory and per-device binding. `verifyToken` already accepts
  several keys (`keys`), which is where rotation would plug in.
- Third-party blocks: `webrun-biscuit` implements them; httpeers-access does not use them.

<a id="examples"></a>

## See it run

- [Tokens and policy](/examples/access-tokens/): roles, capabilities, a stolen token, a foreign
  mesh.
- [Narrowing a token](/examples/delegation/): attenuation, checked at another peer.
- [Passing a right to another peer](/examples/app-grants/): an application grant, narrowed by
  Alice for Carol.
- [A hub in a tab, and an invitation](/examples/hub-invitation/): where tokens come from.

Why the token is attached by the ServiceWorker edge, and what code may wield it, is the
[security model](/docs/security/). How a member gets its first token:
[joining a mesh](/docs/membership/).

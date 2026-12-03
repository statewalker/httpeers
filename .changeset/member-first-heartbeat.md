---
"@statewalker/httpeers-member": patch
---

`startMember` returns once the member's first heartbeat has finished, so a member serves calls as soon as it is ready. Until that heartbeat lands its revocation list is stale and it refuses every token, and another member calling it right after it started was refused 403 `revocation list is stale` (statewalker/httpeers#207).

If the hub refuses that first heartbeat (403: no longer a member; 409: a second node runs this identity), `startMember` now fails with `MemberJoinError` (`not-a-member`, `duplicate-identity` or `presence-refused`), as it does when the resume probe is refused, instead of reporting a member that the next heartbeat would find refused.

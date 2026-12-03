---
"@statewalker/httpeers-member": patch
---

`startMember` returns once the member's first heartbeat has finished, so a member serves calls as soon as it is ready. Until that heartbeat lands its revocation list is stale and it refuses every token, and another member calling it right after it started was refused 403 `revocation list is stale` (statewalker/httpeers#207).

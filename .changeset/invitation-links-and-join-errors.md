---
"@statewalker/httpeers-member": minor
"@statewalker/httpeers-join": minor
"@statewalker/httpeers-qr": patch
---

Invitation links can carry the invitation in the fragment (`joinUrl(page, blob, { in: "fragment" })`),
which the page's server never receives. A session, the paste field and the QR scanners read it from the
fragment or the query (`readJoinInputFromPage`); `joinUrl` still writes the query unless asked.

A failed join says what to do next: the inviter's page could not be reached, or the invitation was used,
expired, unknown or damaged. The original error is in the phase's new `detail`, which the join widget
shows under "Technical details". A failed join can be tried again, with the same invitation: `reconnect()`
does it, and the widget's button reads "Try again".

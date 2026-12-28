---
"@statewalker/httpeers-hub": patch
"@statewalker/httpeers-member": patch
---

Removing a member, or changing its roles, now reaches every other member's view of the mesh. The hub
moved the mesh version only when somebody joined, so the others kept listing a member that was gone.
A removed member's advertisements are withdrawn with it. `HubEndpoints` has the member list as `members`;
change it through that one.

A hub in a browser tab (`startBrowserHub`) marks a member offline once its heartbeats stop, as the Node
hub does. It never did, so a member that had closed its page stayed `online`.

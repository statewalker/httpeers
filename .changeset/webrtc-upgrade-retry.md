---
"@statewalker/httpeers-member": patch
---

`startMember` tries the WebRTC upgrade to the hub once more after a failure that may be transient (a peer connection closed during signalling, a dial out of time) before it falls back to the relay circuit, so one passing failure no longer leaves a member in relay mode, without a reservation, for its whole run (statewalker/httpeers#180). A hub that does not speak the signalling protocol, or a dial with no address, still falls back at once.

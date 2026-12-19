# @statewalker/httpeers-libp2p

## 0.8.2

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: README.md

## 0.8.1

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: dist/hub-link.d.ts, dist/hub-link.d.ts.map, dist/hub-link.js, src/hub-link.ts

## 0.8.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-msgpack ^0.14.1 -> ^0.16.0
  - @statewalker/webrun-rpc ^0.15.1 -> ^0.17.0
  - @statewalker/webrun-streams-libp2p ^0.7.1 -> ^0.9.0

### Patch Changes

- Updated dependencies
  - @statewalker/httpeers-bridge@0.5.0

## 0.7.0

### Minor Changes

- 6664e3b: An adaptive per-port window for the mux, as an opt-in (#128, on webrun-rpc 0.15's adaptive window). Pass `muxPerPeer: { window: "auto" }`, or `window: { initial, min, max, budget }` with any of the four sizes; unset sizes follow the given ones. A port then starts at `initial` (256 KiB). After the ack, the window each side grants follows about one bandwidth-delay product: it grows where a fixed window capped a bulk transfer, on fast or long paths, and shrinks back where more would only queue. It never goes below the window agreed at the open, so peers on older versions interoperate unchanged. `"auto"` means `DEFAULT_MUX_ADAPTIVE_WINDOW`: 256 KiB to start, a 64 KiB floor, 16 MiB per port and 32 MiB per peer in all. Sizes that contradict each other throw when the link is built. The default stays a fixed 256 KiB window: on emulated links, adaptive lifts bulk 4.5× on a 100 Mbit, 100 ms path, but a request beside a download waits longer than behind the fixed window (the bench document has the figures).

## 0.6.0

### Minor Changes

- 8668d22: Move to webrun-wire's current lines: `@statewalker/webrun-rpc` ^0.14.0 (was ^0.11.0), `@statewalker/webrun-streams` ^0.6.0 (was ^0.3.0), `@statewalker/webrun-streams-libp2p` ^0.6.0 (was ^0.3.0), `@statewalker/webrun-http-streams` ^0.8.0 (was ^0.5.0) and `@statewalker/webrun-msgpack` ^0.13.0 (was ^0.10.0). The wire is unchanged: a peer on this version and one on httpeers-libp2p 0.5.0 (webrun-rpc 0.11) read each other on the mux path, each way, a GET and a POST in one round trip, as do callers and serving sides on webrun-rpc 0.10. A 400 or 500 a serving side's codec produces no longer carries the server's stack in its `x-webrun-error` header (webrun-http-streams 0.6). A bundle that also imports these packages should move to the same lines, or it carries two copies of each.
- bd70fa2: Move to `@statewalker/webrun-rpc` ^0.15.1, `@statewalker/webrun-streams-libp2p` ^0.7.1, `@statewalker/webrun-streams` ^0.6.1, `@statewalker/webrun-http-streams` ^0.8.1 and `@statewalker/webrun-msgpack` ^0.14.1. The mux path (the default) keeps its fixed 256 KiB window and its wire. One stream per exchange, which every serving side also serves, and the duplex protocol (`openDuplex`/`serveDuplex`) run on webrun-streams-libp2p's `connect`/`serve`, which now carry each call as a port of a windowed native-port mux (`<protocol>/ports/window`, a 4 MiB window): two peers on this version negotiate that, and against httpeers-libp2p 0.5.0 and older both ends fall back to the old protocol on `<protocol>` itself, each way (tested).
  
  Security: 0.7.1 is required, not merely allowed (statewalker/webrun-wire#195). On 0.7.0 a caller that announced a huge port window and stopped reading made any serving side buffer a whole response. From 0.7.1 such a caller holds about one window on the server (the server's own, clamped) plus one frame, and a write blocked on the stream's drain for `drainTimeoutMs` (15 s by default) drops the exchange. Not yet bounded in time on one stream per exchange or the duplex protocol: a caller that simply stops consuming the body (a stock `connect` that never reads the `Response` included) leaves the server waiting for port credit, and the handler stays parked, holding about a chunk, until the caller reads, cancels or disconnects; the drain bound applies only when the caller's transport backpressures first. statewalker/webrun-wire#201 (time-bound a sender stalled on credit) will close that; the default call path, the mux, already drops credit stalls after `drainTimeoutMs` (`droppingStalledWrites`). `serveDuplex` takes `drainTimeoutMs` too (webrun-streams-libp2p's 5-minute default when unset; on the port protocol 0 or `Infinity` mean no bound, but against httpeers-libp2p 0.5 and older 0 drops at once and `Infinity` overflows to about 1 ms, so pass a large finite value for "never").
  
  A response ends the exchange: request bytes not yet sent are abandoned. `webrun-rpc` and `webrun-msgpack` are now loaded with webrun-streams-libp2p even by a consumer that opts out of the mux.

### Patch Changes

- Updated dependencies [8668d22]
- Updated dependencies [bd70fa2]
  - @statewalker/httpeers-bridge@0.4.0

## 0.5.0

### Minor Changes

- ec6a281: One windowed mux per peer is now the default exchange path (#56). `servePeer`, `createRemote` and `serveTransport` carry every exchange with a peer as a port of one libp2p stream (`/httpeers/1.0.0/mux`) unless `muxPerPeer: false` is passed, which keeps one libp2p stream per exchange as before. Peers interoperate across the change: a mux peer still serves the per-exchange protocol, and a mux caller falls back to a stream per exchange for a peer that does not speak the mux. Measured on a real link, small exchanges run 1.5–2.3x as fast and a request beside a bulk download no longer queues behind it; bulk on high bandwidth-delay links is capped by the 256 KiB default window (raise `window`, or opt out).

## 0.4.1

### Patch Changes

- 3dc6be0: Take `@statewalker/webrun-rpc` 0.11, `@statewalker/webrun-http-streams` 0.5, `@statewalker/webrun-streams` 0.3, `@statewalker/webrun-msgpack` 0.10 and `@statewalker/webrun-streams-libp2p` 0.3.
  
  `httpeers-libp2p` (`muxPerPeer`): the caller's presumed window ack now comes from webrun-rpc (`presumeAck: "always"`), and httpeers' own module for it (`mux-presumed-ack.ts`) is gone, with its silence check: the mux's keepalive counts only what the peer really sends, never a presumed ack, so it notices a frozen peer by itself. An exchange still takes one round trip, also against a peer on webrun-rpc 0.10 in either role. A peer whose ack contradicts the presumption no longer has its mux closed: only the exchange that relied on it fails, with `PeerStreamResetError`, and later exchanges on the same mux presume nothing and succeed. The serving side now pipelines from a port's `open` once it has read a credit on that mux, so an older caller gets a GET's head and body together from its second port on.
  
  The per-exchange path takes webrun-streams-libp2p 0.3's bounded run-ahead: past a consumer that stopped reading, a stream pauses at 64 KiB read ahead (`readHighWaterBytes`) and yamux withholds window updates, instead of buffering up to its 16 MiB window.
  
  A served response body that is idle when its mux dies (an SSE stream between events, a long poll) is now cancelled at once on the mux path; before, it was cancelled only at its next chunk, so a quiet stream never was. On the mux path the cancel reason, the handler's request body and its request's signal carry the session's `PeerGoneError`.
- Updated dependencies [3dc6be0]
  - @statewalker/httpeers-bridge@0.3.1

## 0.4.0

### Minor Changes

- 9075723: The WebRTC transport's STUN/TURN servers can be chosen. Nothing changes by default: with no choice, `@libp2p/webrtc` keeps its own public STUN list.
  
  `httpeers-libp2p` exports `HTTPEERS_ICE_SERVERS` (`stun:stun.httpeers.net:3478`, the mesh's own STUN-only server, then `stun:stun.l.google.com:19302`), the `IceServer` type, `webRTCInitOf(iceServers)` (the `webRTC()` init for a choice) and `parseIceServers(text)` (a comma-separated `stun:`/`stuns:` URL list, `none` for host candidates only; TURN URLs are refused because a list cannot carry their credentials). `browserTransports()` takes `{ iceServers }`.
  
  `httpeers-member` takes `iceServers` in `createBrowserNode`, `browserPlatform`, `createSession` and `createNodeMemberNode`, and adds `nodePlatformWith({ iceServers })`. Pass `HTTPEERS_ICE_SERVERS` to opt into the mesh's STUN server once it is deployed.
- 157fa32: A busy, healthy connection is no longer killed by libp2p's connection monitor. That monitor pings every connection every 10 s and, by default, aborts the whole connection when a ping takes longer than its timeout (at least 5 s); under a bulk transfer on a slow or lossy link the ping waits behind the queued data, so the connection was torn down and every exchange on it failed, on both exchange paths.
  
  `createNode` now disables libp2p's monitor and installs `connectionLiveness()` instead: the same ping (`/ipfs/ping/1.0.0`, same interval, same adaptive timeout), but a failed ping aborts the connection only when nothing was received on it since the ping was sent. A connection that keeps receiving data is kept. Each connection has its own ping timeout, learned only from answered pings, so one slow or failing connection never lengthens another's.
  
  A peer that vanishes silently is still aborted within the ping interval plus that connection's ping timeout: about 15 s with the defaults, as before (measured 13.0 s). While the node is receiving at least 64 KiB on other connections during the failed ping, that is read as a congested shared link and the connection is aborted at its second silent failure in a row instead, within two intervals plus the timeout (about 25 s; measured 23.0 s). Both bounds assume the connection's learned timeout is no longer than the interval; on a slow link where it has grown past the interval, the worst case approaches two intervals plus twice the timeout. That gives an idle connection on a congested link (a relay reservation beside a download) one more interval, not immunity: a queue that delays its pings past two intervals still loses it.
  
  Received bytes are seen from the transport's raw connection on TCP, WebSockets and relayed circuits, and from `RTCPeerConnection.getStats()` on WebRTC; a connection that offers neither is aborted on any failed ping, as libp2p does. `createNode` takes `connectionMonitor` to tune it (`pingIntervalMs`, `pingTimeout`, `abortOnPingFailure: "when-silent" | "always" | "never"`, `silentFailuresWhenBusy`) or `false` to run no monitor. `connectionLiveness`, `CONNECTION_LIVENESS_SERVICE` and their types are exported for nodes built by hand. The `libp2p_connection_monitor_ping_time_milliseconds` metric is still recorded when metrics are configured.
  
  `httpeers-member`'s Node and browser nodes use it too.
- 1c11412: Experimental, off by default (#56): `muxPerPeer` on `servePeer`, `createRemote` and `serveTransport` carries every HTTP exchange with a peer as a windowed virtual port over ONE libp2p stream (`multiplexPort` from `@statewalker/webrun-rpc`, msgpack envelopes, fair framing), on its own protocol, `/httpeers/1.0.0/mux`, instead of one libp2p stream per exchange. `true` takes the defaults (`DEFAULT_MUX_WINDOW`, 256 KiB; `DEFAULT_MUX_FRAME_SIZE`, 31 KiB), or pass `{ window, frameSize, maxMessageBytes, maxReassembledBytes, maxPorts, keepaliveMs, fallback, protocol }`.
  
  - A stalled reader holds only its own port's window, and a dead stream fails every exchange open on it at once with `PeerStreamResetError`; the next call opens a new mux.
  - The serving side keeps the per-exchange path's bounds: at most `maxInboundStreams` exchanges at once per connection across its muxes (a refused port surfaces as `PeerStreamResetError`), an exchange whose response write stays blocked on the caller for `drainTimeoutMs` dropped, which the caller sees as `PeerStreamResetError` (a quiet one is not dropped), messages on the stream bounded by the frame size, reassembly capped at one window, and a keepalive.
  - A peer with the flag serves both protocols; a caller with it falls back to a stream per exchange for a peer without the mux protocol (or, with `fallback: false`, fails with `PeerProtocolUnsupportedError`), and when every mux stream on the connection is taken.
  - Only the option selects it: nothing reads the environment. `startMember` (`@statewalker/httpeers-member`) takes `muxPerPeer` and forwards it.
  - Frames posted in the same task leave the mux stream as one write (up to one Noise message), its read buffer stays within a few frames (`messageTargetOverStream` from webrun-streams-libp2p 0.2 grows its buffer with all the traffic a stream has carried, so the mux path frames its stream itself, in the same wire format), and the stall watch keeps one timer per exchange rather than one per piece. On loopback (`scripts/bench-mux.mjs`) one bulk exchange streams about 55% of the per-exchange path's rate at the default window and about 90% at 4 MiB, small exchanges match it, and 256 B messages on long-lived exchanges run at 60–97% of it.
  - webrun-rpc and webrun-msgpack are loaded with a dynamic `import()` the first time a mux link is used, so the root entry does not load them otherwise.
  
  New exports: `MUX_PROTOCOL`, `muxProtocolOf`, `DEFAULT_MUX_WINDOW`, `DEFAULT_MUX_FRAME_SIZE`, `DEFAULT_MUX_KEEPALIVE_MS`, `MUX_MESSAGE_HEADROOM`, `MUX_MAX_STREAMS_PER_CONNECTION`, `MuxPortClosedError`, and the `MuxPerPeer` / `MuxPerPeerOptions` types. `servePeer`'s `stop()` now also closes the muxes its calls opened (a no-op without the flag). Nothing changes without the flag.
  
  `@statewalker/httpeers-bridge` takes `@statewalker/webrun-rpc` ^0.10.2 (was ^0.5.1). The MessagePort link (`pairedLinks`) uses plain ports, without a window, which behave as before.
- 2e3e21f: WebRTC dials are no longer retried. The retry worked around a race in libdatachannel 0.24.5 and older, where the offerer could start DTLS before the remote fingerprint was committed (`DTLS alert: unknown CA`). libdatachannel 0.24.6 fixes it, and node-datachannel bundles it from 0.33.6.
  
  `reachHub` and the member's pre-dials (`preDialPeer`, the route ensurer) call `node.dial` directly. A WebRTC path that cannot come up now falls back to the relay circuit after one dial timeout instead of three.
  
  `httpeers-libp2p` now depends on `node-datachannel` `^0.33.6` directly, so consumers get the floor (`@libp2p/webrtc` itself accepts `^0.33.4`). Its `./node` entry adds `warnIfOldLibdatachannel()`, which `console.warn`s once if the libdatachannel that `@libp2p/webrtc` loads is older than 0.24.6. It never throws. `versionAtLeast` and `LIBDATACHANNEL_MIN_VERSION` are exported alongside it. `httpeers-member`'s `nodePlatform` calls it when it builds a node.
  
  BREAKING (`httpeers-libp2p`): `dialWebRTC`, `defaultWebRTCAttempts` and `WEBRTC_UPGRADE_ATTEMPTS` are removed; call `node.dial`. If your lockfile gives `@libp2p/webrtc` an older node-datachannel than your own copy, add a pnpm override (`node-datachannel: ^0.33.6`).
- 9e1af46: Takes `@statewalker/webrun-streams-libp2p` 0.2, which ends a call whose stream stopped before the call finished (a dead connection, a reset mid-read, a peer that died after ending its side) with `PeerGoneError` instead of a clean end. `mapPeerCallError` maps it to `PeerStreamResetError`, keeping it as `cause`.
  
  `createRemoteOverLink` takes a new option, `mapBodyError`, for errors that end a response body after its head is in. It maps nothing by default, and `mapError` still sees pre-head failures only. `httpeers-libp2p`'s `createRemote` passes one that maps `PeerGoneError` and nothing else, so a peer that dies mid-body fails the read with `PeerStreamResetError`, while an error the serving peer's own body raises (an app error, a handler's `TimeoutError`) still reaches the reader as the peer sent it.
  
  The `DEFAULT_MAX_CONCURRENT_OUTBOUND` docs (and the bridge README) now say what the permit bounds: calls waiting for a response head, not open streams.

### Patch Changes

- 49c741d: The experimental mux path (`muxPerPeer`, #56) no longer falls behind the per-exchange path on lossy links with many concurrent small exchanges.
  
  - The pieces the HTTP codec writes back to back (a message's head, each body chunk's size line, data and CRLF, the last-chunk marker) now go as one mux message per direction instead of one each, so a 256 B exchange carries about 0.8 KB on the wire each way instead of about 1.2 KB, where the per-exchange path carries about 0.85 KB. Only chunk boundaries move, so peers of any version interoperate. Nothing waits for data that is not already being produced. Tearing an exchange down frees it at once; a producer that is waiting for its next piece (an SSE stream between events) runs its cleanup when that piece comes.
  - Frames gathered into one write now stop at 16 KiB instead of a whole Noise message (64 KB), which the far side can read only once all of it has arrived: on a lossy link such a batch took several round trips to arrive and delivered every exchange in it at once. Bulk frames (31 KiB) no longer share a write, so bulk takes up to twice the writes; its throughput did not change measurably.
  
  On an emulated 10 Mbit/s, 80 ms link with 1% loss, 100 concurrent 256 B exchanges run at about 240/s instead of 110/s (the per-exchange path: about 150/s); with 2 Mbit/s, 200 ms and 3% loss at about 40/s instead of 25/s (per-exchange: 38/s). On the links without loss the same case runs 1.2–1.8 times faster than before.
- 6f9da2c: The experimental mux path (`muxPerPeer`, #56) answers an exchange in one round trip instead of two, and no longer runs concurrent exchanges in lock-step rounds.
  
  - One round trip: the caller takes each port's window agreement as given when it opens the port, so it answers the window handshake right behind its `open` and pipelines its own request at once. The serving side then pipelines its response from the start: head and body arrive together after one round trip, for a GET and for a POST whose handler reads the body. Nothing new goes on the wire (the answer is the same envelope, sent earlier), so callers and serving peers of either version interoperate. The presumption is what every serving build of `/httpeers/1.0.0/mux` acks; if a peer's real ack says otherwise, the caller closes the mux (`PeerStreamResetError`) and the next mux on that connection runs the full handshake; a peer that goes silent while ports keep opening is still detected (the mux is closed with `PeerStreamResetError`, and the next call opens a new one). Until a refusal reaches it, a caller may now send up to one window of request body on a port the serving peer refuses, which that peer drops without buffering.
  - A call right after the peer died no longer fails with `ConnectionClosedError` when libp2p still lists the dying connection: a connection whose muxer is closed is let go before the dial, and a dial that fails that way is retried once.
  - No lock-step: a frame gathered for a combined write no longer waits for the end of a long task: the next frame posted 1 ms or more after it sends it (and what was gathered with it) at once. A burst of exchanges served in one task therefore no longer leaves as one write after the last of them.
  
  On an emulated 100 Mbit/s, 100 ms link, a ping takes 104 ms instead of 207 ms, and 100 concurrent 256 B exchanges run at about 690/s instead of 305/s (the per-exchange path: 440/s).
- b7b63de: Mux per peer (#56): a mux that closes itself (its keepalive finding the peer silent while the stream still looks alive, a failing pump, a stream the peer ended or sent a malformed frame on) now dies the way a dead stream does. Exchanges open on it fail with `PeerStreamResetError` (cause `PeerGoneError`) instead of `UnknownPeerCallError`, and the dead session is dropped, so the next call dials a new mux; before, every later call to that peer failed with "the multiplexer is closed". On the serving side a handler reading its request body sees `PeerGoneError`, and the session no longer lingers in the link's tables.
- Updated dependencies [1c11412]
- Updated dependencies [9e1af46]
  - @statewalker/httpeers-bridge@0.3.0
  - @statewalker/httpeers-core@0.1.4

## 0.3.2

### Patch Changes

- 8bb4121: `dialWebRTC` makes one attempt by default in a browser (`defaultWebRTCAttempts()`), and keeps three under Node. The retry works around a node-datachannel race that browsers don't have. In a browser it only tripled the wait before a member fell back to the relay circuit when WebRTC could not connect: a Guest's join took 18 s instead of 6 s, measured in Chromium with UDP blocked.

## 0.3.1

### Patch Changes

- 8d6ff11: Every call over a link gives its channel back once its exchange is over — a MessagePort pair over `pairedLinks`, a libp2p stream over libp2p. With webrun-http-streams 0.3.0 a call whose response body was read to its end left its duplex open, so every successful call kept its channel for as long as the peer lived; 0.3.1 ends the call however the exchange ends, and these packages now require it (with webrun-rpc 0.5.1, webrun-streams 0.2.3; httpeers-member's webrun-http-browser peer range is ^0.7.1).
  
  `createRemoteOverLink`: a call that times out while its response head is awaited is abandoned for the peer too — its request carries the timeout as its signal, so the peer is told and its handler let go, where before only this side stopped waiting. `pairedLinks` drops each served call once its handler is done (it kept one entry per call until the link was torn down).
  
  A response whose body is never read nor cancelled still holds its channel, as with `fetch`; read or cancel it.
- Updated dependencies [52df011]
- Updated dependencies [8d6ff11]
- Updated dependencies [72bff1e]
  - @statewalker/httpeers-bridge@0.2.1

## 0.3.0

### Minor Changes

- 0bdf79d: Takes `@libp2p/webrtc` 7 and requires `libp2p` ^3.5.1: webrtc 7's transport is typed against `@libp2p/interface-internal` 3.2, which older libp2p 3.x does not provide (the build failed with TS2322 on `registrar.use`). httpeers-member's peer range moves from `@libp2p/webrtc` ^6 to ^7.

## 0.2.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-http-streams ^0.2.2 -> ^0.3.0

### Patch Changes

- Updated dependencies
  - @statewalker/httpeers-bridge@0.2.0

## 0.1.5

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: README.md
- Updated dependencies
- Updated dependencies
  - @statewalker/httpeers-bridge@0.1.4
  - @statewalker/httpeers-core@0.1.3

/**
 * `startMember` — the candidate `member` package's entry point.
 *
 * THIS IS `src/browser/peer-runtime.ts`'s `startBrowserPeer` WITH THREE
 * COUPLINGS LIFTED OUT, and nothing else changed. Every step of the join is
 * the proven one, imported from the stack rather than reimplemented:
 * `dialRelay`, `reachHub`, `reachHubRelayed`, `createPeer`, `resumeMembership`,
 * `redeemInvitation`, `reserveOnHub`, `superviseHubReservation`,
 * `leaveRelay`, `startJoin`, `createRouteEnsurer`, `createEdgeDispatch`.
 * If this file had to re-implement any of them, the seam would be in the
 * wrong place and the rung would have failed.
 *
 * The three couplings, and why each is a platform boundary rather than a
 * preference:
 *
 *   1. `createNode` — `createBrowserNode` hard-codes the browser transport
 *      set (webSockets + webRTC + circuitRelay) and reads the identity key
 *      out of IndexedDB. Node needs `tcp` as well, and its key comes from a
 *      file. The LISTEN ADDRESSES ARE NOT A PLATFORM CHOICE and are kept
 *      identical: a member listens on `/p2p-circuit` + `/webrtc` because it
 *      reserves on its hub, which is what `feat/hub-relay` established.
 *   2. `mountEdge` — the ServiceWorker is how a *page* turns `fetch()` into
 *      a mesh call. Node has no ServiceWorker and needs none: the dispatch
 *      handler IS the edge, callable in process. So the edge is optional,
 *      and `MemberHandle.fetch` is always present — on both platforms it is
 *      the same `createEdgeDispatch` handler, which is the whole isomorphism
 *      claim in one field.
 *   3. `watchWake` — `page-wake.ts` listens on `window`/`document`. A Node
 *      process has no such events; the supervisor's own backstop timer is
 *      what covers it, so the default is a no-op rather than a stub.
 *
 * `rules` replaces `policies`: `peer-runtime.ts` calls the app's `appRules`,
 * which bakes `APP_RULES` — an application's vocabulary — into what ought to
 * be library code. The caller passes a built `RuleSet` instead.
 */

import type { Ed25519PrivateKey, Libp2p } from "@libp2p/interface";
import { peerIdFromString } from "@libp2p/peer-id";
import type { RuleSet } from "@statewalker/httpeers-access";
import { RevocationCache, withAccess } from "@statewalker/httpeers-access";
import type { FetchHandler, MeshView, Mounts, PeerIdStr } from "@statewalker/httpeers-core";
import { ANONYMOUS, forwardLocalOnly, lookupPeer } from "@statewalker/httpeers-core";
import {
  dialRelay,
  HubReservationError,
  leaveRelay,
  type MuxPerPeer,
  reachHub,
  reachHubRelayed,
  reserveOnHub,
  servePeer,
  superviseHubReservation,
} from "@statewalker/httpeers-libp2p";
import { type ConnectionKind, classifyConnection } from "./connection-kind.js";
import { createEdgeDispatch, type EdgeDispatchInit } from "./edge-dispatch.js";
import type { AdvertisementInput, PresenceRefusal } from "./join.js";
import {
  createRouteEnsurer,
  nextInitialSeq,
  REVOCATION_MAX_STALENESS_MS,
  redeemInvitation,
  resumeMembership,
  startJoin,
} from "./join.js";

/** The mesh a member joins: exactly `httpeers.json`'s two fields. */
export interface MeshConfig {
  relayAddrs: string[];
  hubPeerId: string;
}

/** What a platform's edge gives back. The browser's `mountEdge` already returns this shape. */
export interface MemberEdge {
  /** Where this peer's own `fetch()` reaches the mesh, e.g. `https://origin/peers/`. */
  baseUrl: string;
  stop(): Promise<void>;
}

/** The platform adapters — one per thing that genuinely differs between Node and a page. */
export interface MemberPlatform {
  /** Build the libp2p node. Browser: `createBrowserNode`. Node: `createNodeMemberNode` (`./node.ts`). */
  createNode(init: { privateKey?: Ed25519PrivateKey }): Promise<Libp2p>;
  /**
   * Publish `dispatch` at a local URL. Browser: the ServiceWorker edge, via
   * `@statewalker/webrun-http-browser`'s `SwHttpAdapter`. Omitted under Node,
   * where `MemberHandle.fetch` is the edge.
   */
  mountEdge?(init: { key: string; dispatch: FetchHandler }): Promise<MemberEdge>;
  /** Fires when the host wakes (online / visible / resumed) so the supervisor retries at once. Browser: `watchPageWake`. */
  watchWake?(onWake: () => void): () => void;
}

export interface StartMemberInit {
  /** Mount-prefix first segment, and the ServiceWorker adapter key where there is one. */
  key: string;
  /** This peer's own mount table, served to other members and through its own edge. */
  mounts: Mounts;
  /** This peer's rule set, already built. Replaces `peer-runtime.ts`'s `policies` + `appRules`. */
  rules: RuleSet;
  /** The mesh to join. A page may read it from `httpeers.json`; that fetch is the caller's, not this function's. */
  config: MeshConfig;
  platform: MemberPlatform;
  invitationId?: string;
  privateKey?: Ed25519PrivateKey;
  advertisements?: () => AdvertisementInput[];
  onPresenceRefused?: (refusal: PresenceRefusal) => void;
  onState?: (state: MemberState) => void;
  heartbeatIntervalMs?: number;
  keepaliveIntervalMs?: number;
  /**
   * This member's exchanges over one windowed mux per peer instead of one
   * libp2p stream each, forwarded to `servePeer`: ON when unset, the
   * httpeers-libp2p default since httpeers#56. `false` keeps one stream per
   * exchange. See `@statewalker/httpeers-libp2p`'s README.
   */
  muxPerPeer?: MuxPerPeer;
  /**
   * A libp2p node the caller owns, used instead of `platform.createNode`.
   * `startMember` never stops it: not on a failed start, not on `stop()`.
   *
   * One node per mesh is the working rule (two memberships may share a key on
   * two nodes, which links them publicly). A node can serve a second mesh only
   * on a protocol of its own (`protocol`), which that mesh's hub serves too: a
   * node takes one handler per protocol.
   */
  node?: Libp2p;
  /** The libp2p protocol this member serves and calls on, forwarded to `servePeer`. Default: `servePeer`'s. */
  protocol?: string;
}

export type MemberState =
  | "connecting-relay"
  | "starting-peer"
  | "dialing-hub"
  | "resuming"
  | "joining"
  | "awaiting-reservation"
  | "mounting-edge"
  | "ready"
  | "stopped";

export type JoinMethod = "resumed" | "redeemed";

/**
 * How a member reaches its hub. `"direct"` is the WebRTC upgrade, with a
 * reservation on the hub so other members can reach this one through it.
 * `"relay"` is the fallback when that upgrade fails (a hub in Docker on a
 * bridge network), or when it succeeds but the hub then refuses the
 * reservation for want of capacity (see `fallsBackToRelay`): a KEPT limited
 * circuit through the public relay, over which this member calls the hub and
 * nothing else -- no reservation, so no other member can reach it.
 *
 * FIXED FOR A RUN. It is decided once, at join; a relay-mode member re-links
 * over a new circuit and never retries the upgrade (no automatic re-upgrade in
 * v1), so it never becomes `"direct"` without direct mode's reservation. A new
 * join (a reconnect) decides again.
 */
export type HubLink = "direct" | "relay";

export interface MemberHandle {
  peerId: PeerIdStr;
  hubPeerId: string;
  relayAddr: string;
  joinedBy: JoinMethod;
  /**
   * This member's edge, in process. The SAME handler the ServiceWorker
   * serves in a page — `createEdgeDispatch`'s — so a Node caller writes
   * `member.fetch(new Request(\`http://local/${key}/${peer}/x\`))` where a
   * page writes `fetch(\`${baseUrl}${peer}/x\`)`, and both take the identical
   * path from there on.
   */
  fetch: FetchHandler;
  /** Present only where the platform mounted an edge (a page). */
  baseUrl?: string;
  meshView(): MeshView | null;
  token(): string;
  connectionKind(peerId: string): ConnectionKind;
  /** How this member reaches its hub -- see `HubLink`. Constant for the life of this handle. */
  hubLink(): HubLink;
  /**
   * Why this member is in relay mode although its WebRTC upgrade worked -- the
   * hub refused it a reservation -- in words a page can show. Absent when
   * there is nothing unexpected to say: a direct link, or a relay link because
   * the upgrade itself failed (a known deployment shape, see `HubLink`).
   */
  hubLinkNote?: string;
  /**
   * The libp2p node, as an escape hatch.
   *
   * `startBrowserPeer` does not expose it and a page never needs it. It is
   * here because everything that OBSERVES OR PERTURBS THE TRANSPORT has to
   * reach it: `connectionKind` above is already such a thing, and claim 7
   * of this rung — drop the hub link and watch the supervisor restore it —
   * cannot be written without it. A library that hides the node entirely
   * makes its own recovery behaviour untestable from outside.
   */
  node: Libp2p;
  stop(): Promise<void>;
}

/** Neither a direct connection nor the relay reached the hub. */
export class HubUnreachableError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "HubUnreachableError";
  }
}

export class MemberJoinError extends Error {
  constructor(
    readonly reason:
      | "not-a-member"
      | "duplicate-identity"
      | "presence-refused"
      | "invitation-refused",
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "MemberJoinError";
  }
}

/**
 * Does a refused reservation on the hub leave the join standing, in relay
 * mode? Only when the refusal says nothing about THIS member:
 *
 *   - `store-full` (`RESERVATION_REFUSED`) and `resource-limit`
 *     (`RESOURCE_LIMIT_EXCEEDED`) -- the hub is out of capacity. This is the
 *     production failure: a hub's relay grants a fixed number of
 *     reservations, and once they were spent every direct-linked page failed
 *     to join while relay-mode pages worked.
 *   - `no-answer` -- a timeout or a dropped link; nothing was refused.
 *
 * The reservation only lets OTHER members reach this one; everything the
 * member does itself works in relay mode, so failing the join over it is
 * strictly worse than degrading.
 *
 * NOT for `not-a-member` (`PERMISSION_DENIED`): the hub has just accepted
 * this peer, so a hub that now denies it membership contradicts itself (a
 * revocation in between, a gater reading a different store) -- a real fault
 * to report, not a condition to route around. NOT for `no-relay`: a hub
 * deployed without its relay service is a configuration error that would put
 * every member in relay mode silently. NOT for any other status, which is a
 * protocol fault. And not for errors that are not refusals at all.
 */
export function fallsBackToRelay(err: unknown): boolean {
  if (!(err instanceof HubReservationError)) return false;
  return (
    err.refusal === "store-full" || err.refusal === "resource-limit" || err.refusal === "no-answer"
  );
}

/**
 * May a second WebRTC upgrade to the hub succeed where the first failed?
 * Yes, unless the failure says WebRTC cannot work on this route at all:
 *
 *   - `UnsupportedProtocolError` -- the hub does not speak the WebRTC
 *     signalling protocol (a hub started without the upgrade);
 *   - `NoValidAddressesError` -- there is no address to dial.
 *
 * Every other failure may be transient (statewalker/httpeers#180: the peer
 * connection closed by the far side during signalling, a dial that ran out of
 * time on a loaded machine), and one more attempt is cheaper than a member
 * demoted to the relay circuit for its whole run. Matched by `name`, as
 * libp2p's errors carry it, so a copy of `@libp2p/interface` other than this
 * package's is matched too.
 */
export function upgradeMayRecover(err: unknown): boolean {
  const name = err instanceof Error ? err.name : undefined;
  return name !== "UnsupportedProtocolError" && name !== "NoValidAddressesError";
}

export async function startMember(init: StartMemberInit): Promise<MemberHandle> {
  const onState = init.onState ?? ((): void => {});
  const relayAddr = init.config.relayAddrs[0];
  if (relayAddr == null) throw new Error("startMember: config.relayAddrs is empty.");
  const hubPeerId = init.config.hubPeerId;

  onState("connecting-relay");
  // A BORROWED NODE IS NEVER STOPPED HERE. It may carry another membership,
  // and stopping it on a failed start (a second handler for one protocol is
  // refused) would take that membership's links down too.
  const borrowed = init.node;
  const node = borrowed ?? (await init.platform.createNode({ privateKey: init.privateKey }));

  const unwind: Array<() => Promise<void>> =
    borrowed == null ? [async () => await node.stop()] : [];
  const startFailed = async (): Promise<void> => {
    for (const step of [...unwind].reverse()) await step().catch(() => {});
  };

  try {
    await dialRelay(node, relayAddr);

    onState("starting-peer");
    const revocationCache = new RevocationCache({ maxStalenessMs: REVOCATION_MAX_STALENESS_MS });
    // `createPeer` in the prototype did transport + binding + policy + router
    // in one closed function. Here the three are separate packages that meet
    // at a `FetchHandler`: `servePeer` owns the wire and the router,
    // `withAccess` owns who may do what, and neither imports the other.
    const peer = await servePeer({
      node,
      mounts: init.mounts,
      // WITHOUT THIS A MEMBER CANNOT CALL ANOTHER MEMBER AT ALL. The edge
      // hands `/{peerId}/{path}` to `peer.dispatch`, and the router refuses to
      // forward unless asked — deny by default, which is right (R-2: relaying
      // is its own capability). `createPeer` in the prototype supplied this
      // policy; the extraction split it into `servePeer` + `withAccess` and
      // dropped it, and every type check stayed green because a missing
      // optional callback is not a type error. A real mesh found it in one
      // call: 403 `this peer does not relay for you`, from the CALLER's own
      // router.
      allowForward: forwardLocalOnly,
      // Calls TO THE HUB may ride a limited connection, and only those. Set
      // before the link mode is known, and harmless when it turns out to be
      // `"direct"`: the link prefers an unlimited connection whenever one is
      // open. Serving stays closed to limited connections -- the hub's own
      // relay limits are what protect member-to-member traffic.
      callOnLimitedConnection: (peerId) => peerId === hubPeerId,
      ...(init.muxPerPeer == null ? {} : { muxPerPeer: init.muxPerPeer }),
      ...(init.protocol == null ? {} : { protocol: init.protocol }),
      access: withAccess({
        issuer: hubPeerId,
        rules: init.rules,
        selfPeer: node.peerId.toString(),
        // What the TRANSPORT proved. `serveTransport` registers it on the
        // request before dispatch, so reading it back here is the same fact,
        // not a second opinion.
        provenPeer: (req) => lookupPeer(req) ?? ANONYMOUS,
        revocation: revocationCache,
      }),
    });
    unwind.push(async () => await peer.stop());

    // WEBRTC FIRST, TWICE AT MOST, THEN THE RELAY CIRCUIT. Any failure of the
    // upgrade counts: a hub that WebRTC cannot reach fails in more ways than
    // one (no route, ICE timeout, no transport), and the fallback is the same
    // for all. The second attempt is for failures that are gone a moment
    // later (the peer connection closed during signalling, a dial out of time
    // on a loaded machine): the fallback holds for the member's whole run and
    // costs it its reservation, so one transient failure must not decide it
    // (statewalker/httpeers#180). A failure that says WebRTC cannot work on
    // this route is not tried again (`upgradeMayRecover`).
    onState("dialing-hub");
    let hubLink: HubLink;
    let hubLinkNote: string | undefined;
    try {
      try {
        await reachHub(node, relayAddr, hubPeerId);
      } catch (firstErr) {
        if (!upgradeMayRecover(firstErr)) throw firstErr;
        await reachHub(node, relayAddr, hubPeerId);
      }
      hubLink = "direct";
    } catch (upgradeErr) {
      try {
        await reachHubRelayed(node, relayAddr, hubPeerId);
        hubLink = "relay";
      } catch (relayErr) {
        throw new HubUnreachableError(
          `startMember: the hub (${hubPeerId}) could not be reached over WebRTC ` +
            `(${String(upgradeErr)}) nor over a relay circuit (${String(relayErr)}).`,
          { cause: relayErr },
        );
      }
    }

    onState("resuming");
    const seq = nextInitialSeq();
    const resume = await resumeMembership({
      peer,
      hubPeerId,
      addrs: node.getMultiaddrs().map((addr) => addr.toString()),
      advertisements: init.advertisements?.(),
      seq,
    });

    let initialToken: string;
    let joinedBy: JoinMethod;
    if (resume.status === "resumed") {
      initialToken = resume.token;
      joinedBy = "resumed";
    } else if (resume.refusal.kind === "duplicate-identity") {
      throw new MemberJoinError(
        "duplicate-identity",
        `another live peer is already using this identity (${peer.peerId}) on this mesh.`,
      );
    } else if (resume.refusal.kind !== "not-a-member") {
      throw new MemberJoinError(
        "presence-refused",
        `the hub (${hubPeerId}) refused this peer's first heartbeat: ${resume.refusal.message}`,
      );
    } else if (init.invitationId == null) {
      throw new MemberJoinError(
        "not-a-member",
        `the hub (${hubPeerId}) does not list this peer (${peer.peerId}) as a member, and no ` +
          "invitation was supplied.",
      );
    } else {
      onState("joining");
      try {
        const redemption = await redeemInvitation(peer, hubPeerId, init.invitationId);
        initialToken = redemption.token;
        joinedBy = "redeemed";
      } catch (err) {
        throw new MemberJoinError(
          "invitation-refused",
          `the hub (${hubPeerId}) would not accept that invitation. ${String(err)}`,
          { cause: err },
        );
      }
    }

    // A MEMBER RESERVES ON ITS HUB, NOT ON THE PUBLIC RELAY, and only once
    // the hub has accepted it — `hub-relay.ts`'s membership gater refuses
    // everyone else. This is the ordering `feat/hub-relay` established.
    //
    // NOT OVER THE RELAY CIRCUIT. There is nothing to reserve over (the
    // circuit carries only this member's calls), and `leaveRelay` would hang
    // up the circuit itself, since it runs through the relay.
    if (hubLink === "direct") {
      onState("awaiting-reservation");
      const refused = await reserveOnHub(node, hubPeerId).then(
        () => null,
        (err: unknown) => err,
      );
      if (refused != null && !fallsBackToRelay(refused)) throw refused;
      if (refused != null) {
        // DOWN TO RELAY MODE, INTO THE SAME STATE AS A MEMBER WHOSE UPGRADE
        // FAILED: one kept circuit, no supervisor, no `leaveRelay`, the
        // relay-mode re-link below. The WebRTC connection goes, too -- kept, it
        // would make this a "direct" member with none of direct mode's
        // reservation duties, and the hub would report it as direct while this
        // handle says relay. The failed circuit listener stays behind, empty
        // (`reserveOnHub`'s note).
        await node.hangUp(peerIdFromString(hubPeerId)).catch(() => {});
        try {
          await reachHubRelayed(node, relayAddr, hubPeerId);
        } catch (relayErr) {
          throw new HubUnreachableError(
            `startMember: the hub (${hubPeerId}) refused a reservation (${String(refused)}), ` +
              `and the relay circuit to it could not be opened (${String(relayErr)}).`,
            { cause: relayErr },
          );
        }
        hubLink = "relay";
        hubLinkNote =
          "Connected through the relay only: the hub refused this member a reservation, so " +
          "other members cannot reach it; its own calls are unaffected. Reconnecting tries the " +
          `direct link again. (${(refused as Error).message})`;
      }
    }
    if (hubLink === "direct") {
      const supervisor = superviseHubReservation({ node, relayAddr, hubPeerId });
      const unwatchWake = init.platform.watchWake?.(() => supervisor.poke()) ?? ((): void => {});
      unwind.push(async () => {
        unwatchWake();
        supervisor.stop();
      });

      await leaveRelay(node, relayAddr).catch(() => {});
    }

    const join = startJoin({
      peer,
      node,
      hubPeerId,
      relayAddr,
      initialToken,
      initialSeq: seq,
      revocationCache,
      advertisements: init.advertisements,
      onPresenceRefused: init.onPresenceRefused,
      heartbeatIntervalMs: init.heartbeatIntervalMs,
      keepaliveIntervalMs: init.keepaliveIntervalMs,
      // A relay-mode member re-links over a NEW CIRCUIT ONLY, and stays in
      // relay mode: retrying WebRTC here could land it "direct" with none of
      // the reservation duties above. One that joined direct keeps `reachHub`,
      // with the supervisor restoring its reservation.
      relinkHub:
        hubLink === "relay"
          ? async () => {
              await reachHubRelayed(node, relayAddr, hubPeerId);
            }
          : undefined,
    });
    unwind.push(async () => join.stop());
    // READY MEANS SERVING. Until the first heartbeat lands, this member's
    // revocation list is stale and every token it is shown is refused 403; a
    // member another one calls the moment it is "ready" would refuse it
    // (statewalker/httpeers#207). One heartbeat is a presence write, plus the
    // reads its version vector asks for, over the link just made.
    // A REFUSED first heartbeat fails the start, as a refused resume probe
    // does: reporting ready would show a live page until the next tick's
    // refusal, which the session ignores while it is still starting.
    const refusal = await join.firstHeartbeat;
    if (refusal != null) {
      throw new MemberJoinError(
        refusal.kind === "refused" ? "presence-refused" : refusal.kind,
        `the hub (${hubPeerId}) refused this peer's first heartbeat: ${refusal.message}`,
      );
    }

    onState("mounting-edge");
    const dispatchInit: EdgeDispatchInit = {
      dispatch: peer.dispatch,
      key: init.key,
      token: () => join.token(),
      ensureRoute: createRouteEnsurer({
        node,
        relayAddr,
        selfPeerId: peer.peerId,
        hubPeerId,
        meshView: () => join.meshView(),
      }),
    };
    const edgeFetch = createEdgeDispatch(dispatchInit);
    const edge = await init.platform.mountEdge?.({ key: init.key, dispatch: edgeFetch });
    if (edge != null) unwind.push(async () => await edge.stop());

    onState("ready");
    return {
      peerId: peer.peerId,
      hubPeerId,
      relayAddr,
      joinedBy,
      fetch: edgeFetch,
      baseUrl: edge?.baseUrl,
      node,
      meshView: () => join.meshView(),
      token: () => join.token(),
      hubLink: () => hubLink,
      hubLinkNote,
      connectionKind(peerIdStr: string): ConnectionKind {
        try {
          return classifyConnection(
            node
              .getConnections(peerIdFromString(peerIdStr))
              .filter((c) => c.status === "open")
              .map((c) => c.remoteAddr.toString()),
          );
        } catch {
          return "none";
        }
      },
      async stop() {
        for (const step of [...unwind].reverse()) await step().catch(() => {});
        onState("stopped");
      },
    };
  } catch (err) {
    await startFailed();
    throw err;
  }
}

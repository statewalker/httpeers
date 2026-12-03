/**
 * A WebRTC upgrade that fails ONCE does not demote the member to the relay
 * circuit (statewalker/httpeers#180).
 *
 * Under load the member's upgrade to the hub sometimes fails for reasons that
 * are gone a moment later: the far side closes the peer connection during
 * signalling (`RTCPeerConnection connection state became "closed"`), or the
 * dial runs out of time. `startMember` used to fall back to the relay circuit
 * at once, for the whole run: no reservation, so no other member can reach
 * this one. Against the test hub, which does not serve limited connections,
 * the join then died in `resumeMembership` with `PeerStreamResetError` -- the
 * flake of #180. The failure is injected here: the member's first dial to a
 * `/webrtc` address fails as the transport does, and the join must still come
 * up direct.
 */

import type { Libp2p } from "@libp2p/interface";
import { ConnectionFailedError, UnsupportedProtocolError } from "@libp2p/interface";
import { createMounts } from "@statewalker/httpeers-core";
import { type MemberHandle, startMember } from "@statewalker/httpeers-member";
import { afterEach, describe, expect, it } from "vitest";
import {
  HEARTBEAT_INTERVAL_MS,
  MESH_RULES,
  type Mesh,
  memberNode,
  type StartMeshInit,
  startMesh,
  testPlatform,
} from "./mesh-harness.js";

const meshes: Mesh[] = [];
const members: MemberHandle[] = [];
const nodes: Libp2p[] = [];

afterEach(async () => {
  while (members.length > 0)
    await members
      .pop()
      ?.stop()
      .catch(() => {});
  while (nodes.length > 0) await Promise.resolve(nodes.pop()?.stop()).catch(() => {});
  while (meshes.length > 0) await meshes.pop()?.stop();
}, 60_000);

async function mesh(init: StartMeshInit = {}): Promise<Mesh> {
  const live = await startMesh(init);
  meshes.push(live);
  return live;
}

/** A member node whose first `failures` WebRTC dials fail with `error()`; counts them all. */
async function nodeFailingUpgrades(failures: number, error: () => Error) {
  const node = await memberNode();
  nodes.push(node);
  const dial = node.dial.bind(node);
  const counts = { webrtc: 0 };
  node.dial = (async (
    target: Parameters<Libp2p["dial"]>[0],
    options?: Parameters<Libp2p["dial"]>[1],
  ) => {
    if (String(target).includes("/webrtc/")) {
      counts.webrtc++;
      if (counts.webrtc <= failures) throw error();
    }
    return await dial(target, options);
  }) as Libp2p["dial"];
  return { node, counts };
}

async function join(live: Mesh, node: Libp2p): Promise<MemberHandle> {
  const member = await startMember({
    key: "member",
    mounts: createMounts(),
    rules: MESH_RULES,
    config: { relayAddrs: [live.relayAddr], hubPeerId: live.hubPeerId },
    platform: testPlatform,
    invitationId: await live.invite(),
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
    node,
  });
  members.push(member);
  return member;
}

describe("the WebRTC upgrade to the hub", () => {
  it("is tried again after a transient failure, and the member joins direct", async () => {
    const live = await mesh();
    const { node, counts } = await nodeFailingUpgrades(
      1,
      () => new ConnectionFailedError('RTCPeerConnection connection state became "closed"'),
    );
    const member = await join(live, node);
    expect(member.hubLink()).toBe("direct");
    expect(counts.webrtc).toBe(2);
  }, 60_000);

  it("is not tried again when the hub does not speak the signalling protocol", async () => {
    const live = await mesh({ serveOnLimitedConnection: true });
    const { node, counts } = await nodeFailingUpgrades(
      1,
      () =>
        new UnsupportedProtocolError(
          "Protocol selection failed - could not negotiate /webrtc-signaling/0.0.1",
        ),
    );
    const member = await join(live, node);
    expect(member.hubLink()).toBe("relay");
    expect(counts.webrtc).toBe(1);
  }, 60_000);

  it("falls back to the relay circuit when the second attempt fails too", async () => {
    const live = await mesh({ serveOnLimitedConnection: true });
    const { node, counts } = await nodeFailingUpgrades(
      2,
      () => new ConnectionFailedError('RTCPeerConnection connection state became "closed"'),
    );
    const member = await join(live, node);
    expect(member.hubLink()).toBe("relay");
    expect(counts.webrtc).toBe(2);
  }, 60_000);
});

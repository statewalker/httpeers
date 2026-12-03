/**
 * A started member serves calls at once (statewalker/httpeers#207).
 *
 * A member refuses every token while its revocation list is stale, and a new
 * member's list is stale until its first heartbeat has landed: the cache is
 * created empty, and only a successful heartbeat stamps it fresh.
 * `startMember` used to return before that heartbeat finished, so a call
 * reaching the member in between was refused 403 `revocation list is stale`.
 * On a loaded machine the first heartbeat is slow and another member's call
 * lands in that window: the flake of #207 in `shared-node.test.ts`. Here the
 * hub holds every member's first heartbeat for a while, which makes the
 * window as wide as the hold.
 */

import { createMounts, lookupPeer, MESH_TOKEN_HEADER } from "@statewalker/httpeers-core";
import { type MemberHandle, MemberJoinError, startMember } from "@statewalker/httpeers-member";
import { afterEach, describe, expect, it } from "vitest";
import {
  HEARTBEAT_INTERVAL_MS,
  MESH_RULES,
  type Mesh,
  startMesh,
  testPlatform,
} from "./mesh-harness.js";

/** How long the hub holds a member's first heartbeat: longer than a member takes to join. */
const HOLD_MS = 5_000;

const meshes: Mesh[] = [];
const members: MemberHandle[] = [];

afterEach(async () => {
  while (members.length > 0)
    await members
      .pop()
      ?.stop()
      .catch(() => {});
  while (meshes.length > 0) await meshes.pop()?.stop();
}, 60_000);

/**
 * A mesh whose hub answers each member's first heartbeat (the first presence
 * write carrying a token; the resume probe carries none) only after `HOLD_MS`.
 */
async function meshWithSlowFirstHeartbeat(): Promise<Mesh> {
  const beaten = new Set<string>();
  let live: Mesh | undefined;
  live = await startMesh({
    extraMounts: {
      "/.well-known/presence": async (req) => {
        const peer = String(lookupPeer(req));
        if (req.headers.has(MESH_TOKEN_HEADER) && !beaten.has(peer)) {
          beaten.add(peer);
          await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
        }
        // The hub's own handler: the whole `.well-known` surface is one mount.
        const own = live?.hub.mounts.match("/.well-known");
        if (own == null) throw new Error("the hub serves no /.well-known");
        return await own(req);
      },
    },
  });
  meshes.push(live);
  return live;
}

/**
 * A mesh whose hub refuses each member's first heartbeat (its first tokened
 * presence write) with `status`, as a hub does for a membership revoked
 * between the join and that heartbeat (403) or a second node beating under
 * the identity (409). Later writes reach the hub's own handler.
 */
async function meshRefusingFirstHeartbeat(status: number, message: string): Promise<Mesh> {
  const beaten = new Set<string>();
  let live: Mesh | undefined;
  live = await startMesh({
    extraMounts: {
      "/.well-known/presence": async (req) => {
        const peer = String(lookupPeer(req));
        if (req.headers.has(MESH_TOKEN_HEADER) && !beaten.has(peer)) {
          beaten.add(peer);
          return new Response(JSON.stringify({ error: message }), {
            status,
            headers: { "content-type": "application/json" },
          });
        }
        const own = live?.hub.mounts.match("/.well-known");
        if (own == null) throw new Error("the hub serves no /.well-known");
        return await own(req);
      },
    },
  });
  meshes.push(live);
  return live;
}

async function join(live: Mesh, key: string, body: string): Promise<MemberHandle> {
  const mounts = createMounts();
  mounts.provide("/hello", async () => new Response(body));
  const member = await startMember({
    key,
    mounts,
    rules: MESH_RULES,
    config: { relayAddrs: [live.relayAddr], hubPeerId: live.hubPeerId },
    platform: testPlatform,
    invitationId: await live.invite(),
    heartbeatIntervalMs: HEARTBEAT_INTERVAL_MS,
  });
  members.push(member);
  return member;
}

describe("a member's first heartbeat", () => {
  it("has landed when startMember returns: the member serves a call at once", async () => {
    const live = await meshWithSlowFirstHeartbeat();
    const target = await join(live, "target", "hello from target");
    const caller = await join(live, "caller", "caller");

    const res = await caller.fetch(new Request(`http://local/caller/${target.peerId}/hello`));
    expect({ status: res.status, body: await res.text() }).toEqual({
      status: 200,
      body: "hello from target",
    });
  }, 120_000);

  for (const [status, reason] of [
    [403, "not-a-member"],
    [409, "duplicate-identity"],
  ] as const) {
    it(`refused (${status}) makes startMember fail with ${reason}, not report ready`, async () => {
      const live = await meshRefusingFirstHeartbeat(status, "refused by the test hub");
      const outcome = await join(live, `refused-${status}`, "never served").then(
        () => "ready",
        (err: unknown) => (err instanceof MemberJoinError ? err.reason : String(err)),
      );
      expect(outcome).toBe(reason);
    }, 120_000);
  }
});

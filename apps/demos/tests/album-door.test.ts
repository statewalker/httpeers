import { authorize } from "@statewalker/httpeers-access";
import { describe, expect, it, vi } from "vitest";
import { createDoor } from "../src/album/door.js";
import { albumRules } from "../src/shared/policy.js";

const ANNA = "12D3KooWAnna";
const BEN = "12D3KooWBen";

function door() {
  const hub = {
    invitations: {
      create: vi.fn(async () => ({ id: "abc", expiresAt: 1 })),
      status: vi.fn(() => "redeemed"),
    },
    members: { remove: vi.fn() },
    revocations: { revoke: vi.fn() },
  };
  const handle = createDoor({
    hub: () => ({ hub: hub as never, peerId: ANNA, relayAddr: "/dns4/relay" }),
  });
  const call = (method: string, path: string) =>
    handle(new Request(`http://peer${path}`, { method }));
  return { hub, call };
}

describe("the album's door", () => {
  it("makes an invitation for one ordinary member", async () => {
    const { hub, call } = door();
    const res = await call("POST", "/invitations");
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      invitationId: "abc",
      hubPeerId: ANNA,
      relayAddrs: ["/dns4/relay"],
    });
    expect(hub.invitations.create).toHaveBeenCalledWith(["member"], 30 * 60_000);
    expect(await (await call("GET", "/invitations/abc")).json()).toEqual({ status: "redeemed" });
  });

  it("removes somebody and stops their token", async () => {
    const { hub, call } = door();
    expect((await call("DELETE", `/people/${BEN}`)).status).toBe(204);
    expect(hub.members.remove).toHaveBeenCalledWith(BEN);
    expect(hub.revocations.revoke).toHaveBeenCalledWith(BEN);
  });

  it("does not remove the person whose page the album is on", async () => {
    const { hub, call } = door();
    expect((await call("DELETE", `/people/${ANNA}`)).status).toBe(409);
    expect(hub.revocations.revoke).not.toHaveBeenCalled();
  });

  it("answers that it is not ready before the hub has started", async () => {
    const early = createDoor({ hub: () => null });
    const res = await early(new Request("http://peer/invitations", { method: "POST" }));
    expect(res.status).toBe(503);
  });
});

describe("who may do what in the album", () => {
  const may = (roles: string[] | null, operation: string, resource: string): boolean =>
    authorize(
      albumRules(),
      { operation, resource },
      roles == null ? null : ({ sub: BEN, mesh: ANNA, roles, iat: 0, exp: 9e9 } as never),
    ).allowed;

  it.each([
    ["GET", "/images"],
    ["GET", "/images/1"],
    ["POST", "/invitations"],
    ["GET", "/invitations/abc"],
    ["DELETE", `/people/${BEN}`],
  ])("everyone in it may %s %s, and nobody else", (operation, resource) => {
    expect(may(["member"], operation, resource)).toBe(true);
    expect(may(null, operation, resource)).toBe(false);
    expect(may(["stranger"], operation, resource)).toBe(false);
  });

  it("being in it does not open the hub's administration", () => {
    expect(may(["member"], "GET", "/admin/invitations")).toBe(false);
    expect(may(["member"], "DELETE", `/admin/members/${BEN}`)).toBe(false);
  });
});

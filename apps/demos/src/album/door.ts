/**
 * Letting people in and out of the album, as requests to whoever started it:
 *
 *   POST   /invitations        a new single-use invitation
 *   GET    /invitations/{id}   what became of it
 *   DELETE /people/{peerId}    remove somebody, or leave
 *
 * EVERYONE IN THE ALBUM MAY USE THEM (`albumRules`), and the page that runs the
 * hub uses them too. That is what makes it one app: a page does not know, when
 * somebody presses "Invite", which of the two it is.
 *
 * Not the hub's own `/admin`: a member would need the `admin` role for it, which
 * opens far more than these three.
 */

import type { FetchHandler } from "@statewalker/httpeers-core";
import type { Hub } from "@statewalker/httpeers-hub";
import type { JoinBlob } from "@statewalker/httpeers-member";
import { Hono } from "hono";

const INVITATION_TTL_MS = 30 * 60_000;

export interface DoorInit {
  /** `null` until the hub has started: it is given this handler before it exists. */
  hub: () => {
    hub: Pick<Hub, "invitations" | "members" | "revocations">;
    peerId: string;
    relayAddr: string;
  } | null;
}

export function createDoor({ hub }: DoorInit): FetchHandler {
  const app = new Hono();
  app.post("/invitations", async (c) => {
    const at = hub();
    if (at == null) return c.json({ error: "the album is still opening" }, 503);
    const { id } = await at.hub.invitations.create(["member"], INVITATION_TTL_MS);
    const blob: JoinBlob = {
      invitationId: id,
      relayAddrs: [at.relayAddr],
      hubPeerId: at.peerId,
    };
    return c.json(blob, 201);
  });
  app.get("/invitations/:id", (c) =>
    c.json({ status: hub()?.hub.invitations.status(c.req.param("id")) ?? "unknown" }),
  );
  app.delete("/people/:peerId", (c) => {
    const at = hub();
    if (at == null) return c.json({ error: "the album is still opening" }, 503);
    const peerId = c.req.param("peerId");
    if (peerId === at.peerId) return c.json({ error: "the album is on this person's page" }, 409);
    at.hub.members.remove(peerId);
    // Also stops the token they hold, which would otherwise work until it expired.
    at.hub.revocations.revoke(peerId);
    return c.body(null, 204);
  });
  return app.fetch as FetchHandler;
}

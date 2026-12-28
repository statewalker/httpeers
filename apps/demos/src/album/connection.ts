/** The album as a page reaches it, whether the hub is far away or in this very page. */

import type { MeshView } from "@statewalker/httpeers-core";
import type { JoinBlob } from "@statewalker/httpeers-member";
import { asHub } from "../shared/hub-edge.js";

const ANSWER_WITHIN_MS = 15_000;

export interface Connection {
  baseUrl: string;
  peerId: string;
  hubPeerId: string;
  meshView(): MeshView | null;
}

/** An ordinary `fetch()` to the page that runs the hub. */
async function askHub(to: Connection, path: string, method: string): Promise<Response> {
  const init: RequestInit = { method, signal: AbortSignal.timeout(ANSWER_WITHIN_MS) };
  const res = await fetch(
    `${to.baseUrl}${to.hubPeerId}${path}`,
    to.peerId === to.hubPeerId ? asHub(init) : init,
  );
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status}`);
  return res;
}

export async function makeInvitation(to: Connection): Promise<JoinBlob> {
  return (await (await askHub(to, "/invitations", "POST")).json()) as JoinBlob;
}

export async function invitationIsUsed(to: Connection, id: string): Promise<boolean> {
  const { status } = (await (await askHub(to, `/invitations/${id}`, "GET")).json()) as {
    status: string;
  };
  return status !== "unspent";
}

export async function removePerson(to: Connection, peerId: string): Promise<void> {
  await askHub(to, `/people/${peerId}`, "DELETE");
}

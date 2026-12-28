/**
 * What a person who followed an invitation is told when joining did not work.
 *
 * The errors below this module name peer ids, streams and circuits, which is
 * what a developer needs and what a guest can do nothing with. So a failure
 * gets a `message` with a next step in it, and keeps the original text as
 * `detail` for whoever has to diagnose it.
 */

import { PeerCallError } from "@statewalker/httpeers-core";
import { InvitationRefusedError } from "./join.js";
import { HubUnreachableError, MemberJoinError } from "./start-member.js";

export interface JoinFailure {
  message: string;
  /** The original error, for a "technical details" line. Absent when it is the message. */
  detail?: string;
}

const HUB_UNREACHABLE =
  "Could not reach the page that invited you. It has to stay open while you connect: " +
  "check that it is, then try again.";

/** The hub's refusal reasons (`HubState.redeem`), as its answer spells them. */
const REFUSED: ReadonlyArray<[reason: string, message: string]> = [
  [
    "already-redeemed",
    "This invitation has already been used. Each one lets in one person: ask for a new one.",
  ],
  ["expired", "This invitation has expired. Ask for a new one."],
  ["not-found", "This invitation was not recognised. Ask for a new one."],
];

/** Did the attempt fail on the way to the hub, rather than by its decision? */
export function isHubUnreachable(err: unknown): boolean {
  if (err instanceof HubUnreachableError || err instanceof PeerCallError) return true;
  // `startMember` wraps whatever interrupts a redemption, a lost link included.
  return err instanceof MemberJoinError && err.cause !== undefined && isHubUnreachable(err.cause);
}

export function explainJoinFailure(err: unknown): JoinFailure {
  const text = err instanceof Error ? err.message : String(err);
  if (isHubUnreachable(err)) return { message: HUB_UNREACHABLE, detail: text };
  if (err instanceof MemberJoinError && err.cause instanceof InvitationRefusedError) {
    const { body } = err.cause;
    const known = REFUSED.find(([reason]) => body.includes(reason));
    if (known != null) return { message: known[1], detail: text };
  }
  return { message: text };
}

/** Text or an address that was meant to be an invitation and could not be read as one. */
export function explainDamagedLink(err: unknown): JoinFailure {
  return {
    message: "This invitation is damaged or incomplete. Copy the whole link and try again.",
    detail: err instanceof Error ? err.message : String(err),
  };
}

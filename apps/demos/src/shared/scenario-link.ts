/**
 * Which side of a scenario a page is on, and the link from one to the other.
 *
 * ONE BUILD, TWO ORIGINS. A scenario's page is served as `photo.` and as
 * `photo-guest.`: the computer that starts opens the first, and every
 * invitation opens the second. A browser keeps a peer's identity and its
 * ServiceWorker per origin, so somebody with one device can play both parts in
 * two windows, and a guest who later starts a demo of their own is not
 * mistaken for the guest they were.
 */

import {
  invitationFromQrText,
  type JoinBlob,
  joinUrl,
  readJoinInputFromPage,
} from "@statewalker/httpeers-member";

/** Shown before joining. Words from a link: display them, decide nothing by them. */
export interface InvitedBy {
  /** Who invites: "Anna". */
  from?: string;
  /** To what: an album's name. */
  to?: string;
}

const MAX_WORDS = 60;
const REMEMBERED = "httpeers-demo:guest-of";

/** The guest's origin, or this one where the deployment has no second one (a preview, say). */
export function guestPageUrl(here: URL): string {
  const url = new URL("/", here);
  const [, name, rest] = /^([a-z]+)(\..+)$/.exec(here.hostname) ?? [];
  if (name != null && rest?.endsWith(".httpeers.net")) url.hostname = `${name}-guest${rest}`;
  // Two names for this machine are two origins, both allowed to run a ServiceWorker.
  else if (here.hostname === "localhost") url.hostname = "127.0.0.1";
  return url.href;
}

export function scenarioInvitation(here: URL, blob: JoinBlob, by: InvitedBy = {}): string {
  const url = new URL(joinUrl(guestPageUrl(here), blob, { in: "fragment" }));
  const params = new URLSearchParams(url.hash.slice(1));
  for (const key of ["from", "to"] as const) {
    const words = by[key]?.trim();
    if (words) params.set(key, words.slice(0, MAX_WORDS));
  }
  url.hash = params.toString();
  return url.href;
}

export interface GuestVisit {
  by: InvitedBy;
  /** The link still carries an invitation to use. */
  invited: boolean;
}

type Store = Pick<Storage, "getItem" | "setItem">;

/**
 * This page as a guest's, or `null` when it is the starting computer's.
 *
 * The link leaves the address once it is used, so what it said is kept for the
 * next visit.
 */
export function readGuestVisit(here: URL, store: Store): GuestVisit | null {
  if (carriesInvitation(here)) {
    const params = new URLSearchParams(here.hash.slice(1));
    const by: InvitedBy = {};
    for (const key of ["from", "to"] as const) {
      const words = params.get(key)?.trim().slice(0, MAX_WORDS);
      if (words) by[key] = words;
    }
    try {
      store.setItem(REMEMBERED, JSON.stringify(by));
    } catch {
      // Storage refused: the names are missing on the next visit, nothing else.
    }
    return { by, invited: true };
  }
  const saved = read(store);
  if (saved != null) return { by: saved, invited: false };
  const guestOrigin = /^[a-z]+-guest\./.test(here.hostname) || here.hostname === "127.0.0.1";
  return guestOrigin ? { by: {}, invited: false } : null;
}

function carriesInvitation(here: URL): boolean {
  try {
    return readJoinInputFromPage(here) != null;
  } catch {
    // Damaged, and still a guest's link: their page is the one that can say so.
    return invitationFromQrText(here.href) != null;
  }
}

function read(store: Store): InvitedBy | null {
  try {
    const saved = JSON.parse(store.getItem(REMEMBERED) ?? "null") as InvitedBy | null;
    return saved != null && typeof saved === "object" ? saved : null;
  } catch {
    return null;
  }
}

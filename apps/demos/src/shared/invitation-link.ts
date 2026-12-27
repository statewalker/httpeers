/**
 * The links the demo pages hand each other.
 *
 * An invitation is not tied to a page, but the link that carries it has to
 * open one, and it must not be the hub's own: the hub ignores invitations and
 * would found a second mesh on the guest's device. So the hub asks what the
 * guest should do, and links to the page that does it.
 */

import { type JoinBlob, joinUrl, readJoinInputFromPage } from "@statewalker/httpeers-member";

/** The pages a guest can be sent to, by the first label of their domain. */
export const GUEST_PAGES = ["app", "images", "proxy"] as const;
export type GuestPage = (typeof GUEST_PAGES)[number];

/** Same names, both origins: the deployed sites are `hub.`, `app.`, … of one domain. */
export function guestPageUrl(page: GuestPage, hub: URL): string | null {
  if (hub.hostname.startsWith("hub.")) {
    const url = new URL("/", hub);
    url.hostname = `${page}.${hub.hostname.slice("hub.".length)}`;
    return url.href;
  }
  // On this machine each page has a port of its own, which the hub is told in
  // its address (`?app=http://localhost:5174/`). Only here: on a deployed hub
  // it would let a link send invitations to a page of its author's choosing.
  if (!isLocal(hub)) return null;
  const given = hub.searchParams.get(page);
  if (given == null || !URL.canParse(given)) return null;
  const url = new URL(given);
  return isLocal(url) ? url.href : null;
}

function isLocal(url: URL): boolean {
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  );
}

/** The link for a guest, or `null` where this hub does not know the page's address. */
export function invitationLink(page: GuestPage, hub: URL, blob: JoinBlob): string | null {
  const pageUrl = guestPageUrl(page, hub);
  return pageUrl == null ? null : joinUrl(pageUrl, blob, { in: "fragment" });
}

/** `url` without the invitation it carried, or `null` when it carries none. */
export function withoutInvitation(href: string): string | null {
  const url = new URL(href);
  try {
    if (readJoinInputFromPage(url) == null) return null;
  } catch {
    return null; // Damaged: leave it, the page is showing a message about it.
  }
  if (readJoinInputFromPage({ search: "", hash: url.hash }) != null) url.hash = "";
  for (const name of ["join", "invite"]) url.searchParams.delete(name);
  return url.href;
}

/** Once joined, drop the spent invitation: a reload or a bookmark resumes without it. */
export function dropSpentInvitation(): void {
  const clean = withoutInvitation(location.href);
  if (clean != null) history.replaceState(history.state, "", clean);
}

/**
 * Opening a second link in a tab that already shows the page changes only the
 * fragment, which loads nothing. Load it, as a link in the query would.
 */
export function followLaterInvitations(): void {
  addEventListener("hashchange", () => {
    if (withoutInvitation(location.href) != null) location.reload();
  });
}

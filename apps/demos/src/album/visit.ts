/**
 * Which album this page is showing, and the links that open it elsewhere.
 *
 * ONE ADDRESS FOR EVERYBODY. The page opened to start an album and the page an
 * invitation opens are the same; what differs is only what this browser holds:
 * an invitation in the address, an album it was let into, or one of its own.
 */

import { type JoinBlob, joinUrl, readJoinInputFromPage } from "@statewalker/httpeers-member";
import { readSaved, save } from "./saved.js";

/** From a link: display these words, decide nothing by them. */
export interface AlbumWords {
  /** Who invites. */
  from?: string;
  /** Whoever started it, whose page has to be open. */
  host?: string;
  /** The album's name. */
  album?: string;
}

export interface JoinedAlbum extends AlbumWords {
  hubPeerId: string;
}

export type Visit =
  /** This browser runs it, or is about to. */
  | { kind: "own" }
  | { kind: "joined"; album: JoinedAlbum; invited: boolean }
  /** The address holds an invitation that cannot be read. */
  | { kind: "damaged" };

const WORDS = ["from", "host", "album"] as const;
const MAX_WORDS = 60;
const JOINED = "joined";
const OWN_HUB = "own-hub";

export function readVisit(here: URL): Visit {
  let link: ReturnType<typeof readJoinInputFromPage>;
  try {
    link = readJoinInputFromPage(here);
  } catch {
    return { kind: "damaged" };
  }
  if (link != null) {
    if (link.kind !== "blob") return { kind: "damaged" };
    const { hubPeerId } = link.blob;
    // Whoever tries their own link should get their album, not a page waiting for itself.
    if (hubPeerId === readSaved(OWN_HUB)) return { kind: "own" };
    const params = new URLSearchParams(here.hash.slice(1));
    const album: JoinedAlbum = { hubPeerId };
    for (const key of WORDS) {
      const words = params.get(key)?.trim().slice(0, MAX_WORDS);
      if (words) album[key] = words;
    }
    return { kind: "joined", album, invited: true };
  }
  try {
    const album = JSON.parse(readSaved(JOINED)) as JoinedAlbum;
    if (typeof album.hubPeerId === "string") return { kind: "joined", album, invited: false };
  } catch {
    // Nothing saved.
  }
  return { kind: "own" };
}

/** Come back to this album next time. Only once they join: looking at a link changes nothing. */
export const rememberJoined = (album: JoinedAlbum): void => save(JOINED, JSON.stringify(album));
export const rememberOwnHub = (peerId: string): void => save(OWN_HUB, peerId);

/** Back to this browser's own album, or to starting one. */
export function openOwnAlbum(): void {
  save(JOINED, "");
  location.replace("/");
}

/**
 * The second address of the same app. A browser keeps one identity per address,
 * so somebody trying this alone needs another one to be a second person.
 */
export function secondAddress(here: URL): string | null {
  const url = new URL("/", here);
  if (here.hostname === "album.httpeers.net") url.hostname = "album-guest.httpeers.net";
  else if (here.hostname === "localhost") url.hostname = "127.0.0.1";
  else return null;
  return url.href;
}

function firstAddress(here: URL): string {
  const url = new URL("/", here);
  if (here.hostname === "album-guest.httpeers.net") url.hostname = "album.httpeers.net";
  else if (here.hostname === "127.0.0.1") url.hostname = "localhost";
  return url.href;
}

export interface AlbumInvitation {
  id: string;
  url: string;
  /** The same invitation for a second window of this browser, where there can be one. */
  otherWindowUrl: string | null;
}

export function albumInvitation(here: URL, blob: JoinBlob, words: AlbumWords): AlbumInvitation {
  const link = (page: string): string => {
    // In the fragment: the site's server never sees the invitation or the names.
    const url = new URL(joinUrl(page, blob, { in: "fragment" }));
    const params = new URLSearchParams(url.hash.slice(1));
    for (const key of WORDS) {
      const value = words[key]?.trim();
      if (value) params.set(key, value.slice(0, MAX_WORDS));
    }
    url.hash = params.toString();
    return url.href;
  };
  const second = secondAddress(here);
  return {
    id: blob.invitationId,
    url: link(firstAddress(here)),
    otherWindowUrl: second == null ? null : link(second),
  };
}

/**
 * Who is in the album, and what each of them shows, kept from one look to the
 * next. Pure: the page asks the peers, this decides what the answers mean.
 *
 * THREE WAYS TO BE ABSENT, AND THEY READ DIFFERENTLY. Somebody who closed the
 * page is still a member: they stay, greyed, with the photos already seen.
 * Somebody who was removed is not: they go, photos included. And somebody who
 * joined a moment ago has not said their name yet: they wait.
 */

import type { MeshView } from "@statewalker/httpeers-core";
import type { ImageInfo } from "../shared/images.js";

/** What a member advertises when it shows photos; its title is the person's name. */
export const PHOTOS_KIND = "images";

export interface Person {
  peerId: string;
  name: string;
  /** This page's own. */
  self: boolean;
  /** Whoever started the album. */
  host: boolean;
  online: boolean;
  photos: ImageInfo[];
}

export interface Look {
  view: MeshView;
  hubPeerId: string;
  /** Each asked peer's list, or `null` when it did not answer. */
  lists: ReadonlyMap<string, ImageInfo[] | null>;
}

export interface Own {
  peerId: string;
  name: string;
  photos: ImageInfo[];
}

/** The peers whose photos to ask for: everyone who shows some, but this page. */
export function peersToAsk(view: MeshView, self: string): string[] {
  const shown = view.advertisements.filter((ad) => ad.kind === PHOTOS_KIND);
  return [...new Set(shown.map((ad) => ad.peerId))].filter((id) => id !== self);
}

export function lookAgain(before: readonly Person[], own: Own, look: Look): Person[] {
  const { view, hubPeerId, lists } = look;
  const known = new Map(before.map((person) => [person.peerId, person]));
  const names = new Map(
    view.advertisements
      .filter((ad) => ad.kind === PHOTOS_KIND)
      .map((ad) => [ad.peerId, ad.title.trim()] as const),
  );
  // The hub shows photos without being a member of its own mesh.
  const present = new Set([hubPeerId, ...view.members.map((member) => member.peerId)]);
  present.delete(own.peerId);

  const others: Person[] = [];
  for (const peerId of present) {
    const old = known.get(peerId);
    const name = names.get(peerId) || old?.name;
    if (name == null) continue;
    const list = lists.get(peerId) ?? null;
    others.push({
      peerId,
      name,
      self: false,
      host: peerId === hubPeerId,
      online: list != null,
      photos: list ?? old?.photos ?? [],
    });
  }
  others.sort((a, b) => Number(b.host) - Number(a.host) || a.name.localeCompare(b.name));
  const me: Person = { ...own, self: true, host: own.peerId === hubPeerId, online: true };
  return [me, ...others];
}

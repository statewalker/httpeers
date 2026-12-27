import type { MeshView } from "@statewalker/httpeers-core";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ImageInfo } from "../shared/images.js";
import type { OwnPhotos } from "./own-photos.js";
import { lookAgain, type Person, peersToAsk } from "./people.js";

const LOOK_EVERY_MS = 2_500;
/** Longer than a slow answer, shorter than a visitor's patience with a grey name. */
const ANSWER_WITHIN_MS = 6_000;

export interface AlbumLink {
  baseUrl: string;
  peerId: string;
  hubPeerId: string;
  meshView(): MeshView | null;
}

/**
 * The people in the album, asked again and again. Every question is an ordinary
 * `fetch()` to that person's own browser.
 */
export function useAlbum(
  link: AlbumLink | null,
  own: { name: string; photos: OwnPhotos | null },
): { people: Person[]; add(files: readonly File[]): Promise<string[]> } {
  const [people, setPeople] = useState<Person[]>([]);
  const latest = useRef({ link, own });
  latest.current = { link, own };
  const looking = useRef(false);

  const look = useCallback(async () => {
    const { link: now, own: me } = latest.current;
    const view = now?.meshView();
    if (now == null || view == null || me.photos == null || looking.current) return;
    looking.current = true;
    try {
      const asked = await Promise.all(
        peersToAsk(view, now.peerId).map(
          async (peerId) => [peerId, await listOf(now.baseUrl, peerId)] as const,
        ),
      );
      const mine = { peerId: now.peerId, name: me.name, photos: me.photos.list() };
      setPeople((before) =>
        lookAgain(before, mine, { view, hubPeerId: now.hubPeerId, lists: new Map(asked) }),
      );
    } finally {
      looking.current = false;
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => void look(), LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [look]);

  return {
    people,
    async add(files) {
      const { photos } = latest.current.own;
      if (photos == null) return [];
      const problems = await photos.add(files);
      setPeople((all) => all.map((p) => (p.self ? { ...p, photos: photos.list() } : p)));
      return problems;
    },
  };
}

async function listOf(baseUrl: string, peerId: string): Promise<ImageInfo[] | null> {
  try {
    const res = await fetch(`${baseUrl}${peerId}/images`, {
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
    if (!res.ok) return null;
    const { images } = (await res.json()) as { images?: ImageInfo[] };
    return Array.isArray(images) ? images : null;
  } catch {
    return null;
  }
}

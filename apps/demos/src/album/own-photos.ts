/**
 * This person's photos in ONE album: kept in this browser, so a reload does not empty the
 * album, and served to the others from here and nowhere else.
 */

import type { FetchHandler } from "@statewalker/httpeers-core";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { clear, createStore, entries, set, type UseStore } from "idb-keyval";
import { createImagesEndpoint, type ImageInfo, imagePath } from "../shared/images.js";
import { fileToImage } from "../shared/local-image.js";

interface Saved {
  info: ImageInfo;
  bytes: Uint8Array;
  at: number;
}

export interface OwnPhotos {
  /** `GET /images` and `GET /images/{id}`. */
  serve: FetchHandler;
  list(): ImageInfo[];
  /** For this page's own `<img>`: no request at all. */
  urlOf(id: string): string | undefined;
  /** Resolves to what could not be added, in words. */
  add(files: readonly File[]): Promise<string[]>;
  /** Delete them from this browser. */
  forget(): Promise<void>;
}

export async function openOwnPhotos(
  /** The album's hub, or "own". A photo added to one album is never shown in another. */
  albumId: string,
  store: UseStore = createStore(`httpeers-album:${albumId}`, "photos"),
): Promise<OwnPhotos> {
  const files = new MemFilesApi();
  const images: ImageInfo[] = [];
  const urls = new Map<string, string>();

  const show = async ({ info, bytes }: Pick<Saved, "info" | "bytes">): Promise<void> => {
    await files.write(imagePath(info.id), [bytes]);
    urls.set(
      info.id,
      URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: info.contentType })),
    );
    images.push(info); // Last: once listed, the others may ask for it.
  };

  try {
    const saved = (await entries<string, Saved>(store)).map(([, photo]) => photo);
    for (const photo of saved.sort((a, b) => a.at - b.at)) await show(photo);
  } catch (err) {
    console.warn("album: could not read the photos kept in this browser:", err);
  }

  return {
    serve: createImagesEndpoint({ files, images }),
    list: () => [...images],
    urlOf: (id) => urls.get(id),
    forget: () => clear(store),
    async add(chosen) {
      const problems: string[] = [];
      for (const file of chosen) {
        // An SVG can carry script, and these are shown on other people's pages.
        if (file.type === "image/svg+xml") {
          problems.push(`${file.name} is a drawing, not a photo.`);
          continue;
        }
        try {
          const photo = await fileToImage(file);
          await show(photo);
          await set(photo.info.id, { ...photo, at: Date.now() } satisfies Saved, store).catch(() =>
            problems.push(`${file.name} is shared, but this browser has no room to keep it.`),
          );
        } catch {
          problems.push(`${file.name} is not a photo this page can use.`);
        }
      }
      return problems;
    },
  };
}

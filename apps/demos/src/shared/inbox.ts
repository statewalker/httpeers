/**
 * `POST /inbox` -- the computer's side of the photo scenario: a picture's bytes
 * in the body, answered `201` once every one of them has arrived.
 *
 * A picture that came from another device is DATA and stays data: only formats
 * a browser draws without running anything are taken (an SVG can carry script),
 * and the page shows them in an `<img>` and never opens them.
 */

import { bodyOf, type FetchHandler, lookupPeer } from "@statewalker/httpeers-core";

export const MAX_PICTURE_BYTES = 50 * 1024 * 1024;
const PICTURE_TYPES = /^image\/(jpeg|png|webp|gif|avif|heic|heif)$/;

export interface Arrival {
  id: string;
  /** The peer the transport proved is sending. */
  from: string;
  received: number;
  /** What the sender said it would send, where it did. */
  total?: number;
}

export interface Picture {
  id: string;
  from: string;
  blob: Blob;
  /** From the first byte to the last. */
  ms: number;
}

export interface InboxInit {
  onProgress(arrival: Arrival): void;
  onPicture(picture: Picture): void;
  /** The sender went away, or sent too much: forget this arrival. */
  onAbandoned(id: string): void;
  maxBytes?: number;
}

const refuse = (status: number, error: string): Response => Response.json({ error }, { status });

export function createInbox(init: InboxInit): FetchHandler {
  const maxBytes = init.maxBytes ?? MAX_PICTURE_BYTES;
  return async (request) => {
    if (request.method !== "POST") return refuse(405, "send a picture with POST");
    const from = lookupPeer(request);
    if (from == null || typeof from !== "string") return refuse(401, "unknown sender");
    const type = (request.headers.get("content-type") ?? "").split(";")[0]?.trim() ?? "";
    if (!PICTURE_TYPES.test(type)) return refuse(415, "not a picture this page can show");

    const said = Number(request.headers.get("x-picture-bytes"));
    const total = Number.isSafeInteger(said) && said > 0 ? said : undefined;
    if (total != null && total > maxBytes) return refuse(413, "the picture is too big");

    const id = crypto.randomUUID();
    const started = performance.now();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let received = 0;
    init.onProgress({ id, from, received, total });
    try {
      const body = await bodyOf(request);
      if (body != null) {
        for await (const part of chunksOf(body)) {
          received += part.length;
          if (received > maxBytes) {
            init.onAbandoned(id);
            return refuse(413, "the picture is too big");
          }
          parts.push(part);
          init.onProgress({ id, from, received, total });
        }
      }
    } catch {
      init.onAbandoned(id);
      return refuse(400, "the picture did not arrive whole");
    }
    if (received === 0 || (total != null && received !== total)) {
      init.onAbandoned(id);
      return refuse(400, "the picture did not arrive whole");
    }
    init.onPicture({ id, from, blob: new Blob(parts, { type }), ms: performance.now() - started });
    return Response.json({ received }, { status: 201 });
  };
}

async function* chunksOf(body: BodyInit): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const stream = body instanceof ReadableStream ? body : new Response(body).body;
  if (stream == null) return;
  const reader = (stream as ReadableStream<Uint8Array<ArrayBuffer>>).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    // Stops the sender when this loop is left early; a finished stream ignores it.
    reader.cancel().catch(() => {});
  }
}

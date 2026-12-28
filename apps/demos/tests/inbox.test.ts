import { registerPeer } from "@statewalker/httpeers-core";
import { describe, expect, it, vi } from "vitest";
import { createInbox } from "../src/shared/inbox.js";

const PHONE = "12D3KooWphone";

function inbox(maxBytes?: number) {
  const seen = { onProgress: vi.fn(), onPicture: vi.fn(), onAbandoned: vi.fn() };
  return { seen, handle: createInbox({ ...seen, maxBytes }) };
}

function post(body: BodyInit, headers: Record<string, string> = {}): Request {
  const request = new Request("http://peer/inbox", {
    method: "POST",
    headers: { "content-type": "image/jpeg", ...headers },
    body,
    duplex: "half",
  } as RequestInit);
  registerPeer(request, PHONE);
  return request;
}

describe("the photo inbox", () => {
  it("hands over the picture, whole, with who sent it", async () => {
    const { seen, handle } = inbox();
    const res = await handle(post(new Uint8Array([1, 2, 3]), { "x-picture-bytes": "3" }));
    expect(res.status).toBe(201);
    const picture = seen.onPicture.mock.calls[0]?.[0];
    expect(picture.from).toBe(PHONE);
    expect(picture.blob.type).toBe("image/jpeg");
    expect([...new Uint8Array(await picture.blob.arrayBuffer())]).toEqual([1, 2, 3]);
    expect(seen.onProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ received: 3, total: 3 }),
    );
  });

  it.each(["image/svg+xml", "text/html", ""])("refuses %j: it could carry script", async (type) => {
    const { seen, handle } = inbox();
    expect((await handle(post("<x/>", { "content-type": type }))).status).toBe(415);
    expect(seen.onProgress).not.toHaveBeenCalled();
  });

  it("refuses a sender the transport did not name", async () => {
    const { handle } = inbox();
    const nobody = new Request("http://peer/inbox", {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: "x",
    });
    expect((await handle(nobody)).status).toBe(401);
  });

  it("stops at the limit, whatever size was announced", async () => {
    const { seen, handle } = inbox(4);
    expect((await handle(post("12345", { "x-picture-bytes": "2" }))).status).toBe(413);
    expect(seen.onPicture).not.toHaveBeenCalled();
    expect(seen.onAbandoned).toHaveBeenCalledOnce();
  });

  it("does not show half a picture", async () => {
    const { seen, handle } = inbox();
    const broken = new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array([1]));
      },
      pull(c) {
        c.error(new Error("the phone went away"));
      },
    });
    expect((await handle(post(broken))).status).toBe(400);
    expect((await handle(post("12", { "x-picture-bytes": "3" }))).status).toBe(400);
    expect(seen.onPicture).not.toHaveBeenCalled();
    expect(seen.onAbandoned).toHaveBeenCalledTimes(2);
  });
});

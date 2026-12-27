import { decodeJoinBlob, invitationFromQrText } from "@statewalker/httpeers-member";
import { decodeQr, qrModules } from "@statewalker/httpeers-qr";
import { describe, expect, it } from "vitest";
import { guestPageUrl, invitationLink, withoutInvitation } from "../src/shared/invitation-link.js";

const BLOB = {
  invitationId: "35489006".repeat(4),
  relayAddrs: [`/dns4/relay.httpeers.net/tcp/443/tls/ws/p2p/12D3KooW${"R".repeat(44)}`],
  hubPeerId: `12D3KooW${"H".repeat(44)}`,
};
const HUB = new URL("https://hub.httpeers.net/?x=1#y");

describe("the hub's invitation link", () => {
  it("opens the page the guest needs, never the hub", () => {
    expect(guestPageUrl("app", HUB)).toBe("https://app.httpeers.net/");
    expect(guestPageUrl("images", HUB)).toBe("https://images.httpeers.net/");
    expect(guestPageUrl("proxy", HUB)).toBe("https://proxy.httpeers.net/");
  });

  it("takes a page's address from the hub's own only on this machine", () => {
    const page = encodeURIComponent("http://localhost:5174/");
    expect(guestPageUrl("app", new URL(`http://localhost:5173/?app=${page}`))).toBe(
      "http://localhost:5174/",
    );
    const evil = encodeURIComponent("https://evil.example/");
    expect(guestPageUrl("app", new URL(`http://localhost:5173/?app=${evil}`))).toBeNull();
    expect(guestPageUrl("app", new URL(`https://hub.httpeers.net/?app=${evil}`))).toBe(
      "https://app.httpeers.net/",
    );
    expect(guestPageUrl("app", new URL(`https://demo.example/?app=${page}`))).toBeNull();
  });

  it("survives its QR code, which a camera app reads as a web address", () => {
    const link = invitationLink("app", HUB, BLOB) ?? "";
    const read = decodeQr(raster(qrModules(link)));
    expect(read).toBe(link);
    expect(new URL(read ?? "").origin).toBe("https://app.httpeers.net");
    // And this project's own scanners still find the invitation in it.
    expect(decodeJoinBlob(invitationFromQrText(read ?? "") ?? "")).toEqual(BLOB);
  });
});

describe("withoutInvitation", () => {
  it("drops the invitation and nothing else", () => {
    const link = invitationLink("app", HUB, BLOB) ?? "";
    expect(withoutInvitation(link)).toBe("https://app.httpeers.net/");
    expect(withoutInvitation("https://a.example/?theme=dark&invite=abc#top")).toBe(
      "https://a.example/?theme=dark#top",
    );
  });

  it("is null when there is none, or it is damaged", () => {
    expect(withoutInvitation("https://a.example/#top")).toBeNull();
    expect(withoutInvitation("https://a.example/#join=eyJbroken")).toBeNull();
  });
});

/** The code as pixels, four to a module, with a quiet zone. */
function raster(modules: boolean[][]): { data: Uint8ClampedArray; width: number; height: number } {
  const scale = 4;
  const quiet = 4;
  const size = (modules.length + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!modules[Math.floor(y / scale) - quiet]?.[Math.floor(x / scale) - quiet]) continue;
      data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
    }
  }
  return { data, width: size, height: size };
}

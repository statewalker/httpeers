import { describe, expect, it } from "vitest";
import { guestPageUrl, readGuestVisit, scenarioInvitation } from "../src/shared/scenario-link.js";

const BLOB = {
  invitationId: "35489006".repeat(4),
  relayAddrs: [`/dns4/relay.httpeers.net/tcp/443/tls/ws/p2p/12D3KooW${"R".repeat(44)}`],
  hubPeerId: `12D3KooW${"H".repeat(44)}`,
};
const ALBUM = new URL("https://album.httpeers.net/");
const memory = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
};

describe("a scenario's invitation", () => {
  it("opens the guest's own origin", () => {
    expect(guestPageUrl(ALBUM)).toBe("https://album-guest.httpeers.net/");
    expect(guestPageUrl(new URL("http://localhost:5173/x?y#z"))).toBe("http://127.0.0.1:5173/");
    expect(guestPageUrl(new URL("https://preview.example/"))).toBe("https://preview.example/");
  });

  it("says who invites, to the page and not to the site's host", () => {
    const link = new URL(scenarioInvitation(ALBUM, BLOB, { from: "Anna", to: "Tea & cake" }));
    expect(link.search).toBe("");
    expect(readGuestVisit(link, memory())).toEqual({
      by: { from: "Anna", to: "Tea & cake" },
      invited: true,
    });
  });

  it("knows a returning guest from whoever started", () => {
    const store = memory();
    const link = new URL(scenarioInvitation(ALBUM, BLOB, { from: "Anna" }));
    expect(readGuestVisit(ALBUM, store)).toBeNull();
    readGuestVisit(link, store);
    expect(readGuestVisit(new URL("/", link), store)).toEqual({
      by: { from: "Anna" },
      invited: false,
    });
  });
});

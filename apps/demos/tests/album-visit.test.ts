import { beforeEach, describe, expect, it, vi } from "vitest";
import { albumInvitation, readVisit, rememberJoined, rememberOwnHub } from "../src/album/visit.js";

const HUB = `12D3KooW${"H".repeat(44)}`;
const BLOB = {
  invitationId: "35489006".repeat(4),
  relayAddrs: [`/dns4/relay.httpeers.net/tcp/443/tls/ws/p2p/12D3KooW${"R".repeat(44)}`],
  hubPeerId: HUB,
};
const ALBUM = new URL("https://album.httpeers.net/");
const WORDS = { from: "Ben", host: "Anna", album: "Tea & cake" };
const link = () => new URL(albumInvitation(ALBUM, BLOB, WORDS).url);

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
});

describe("an album's links", () => {
  it("open the same address, whoever invites", () => {
    expect(link().origin).toBe(ALBUM.origin);
    const fromSecond = albumInvitation(new URL("https://album-guest.httpeers.net/"), BLOB, WORDS);
    expect(new URL(fromSecond.url).origin).toBe(ALBUM.origin);
    expect(fromSecond.otherWindowUrl).toBeNull();
  });

  it("offer a second address to somebody trying it alone", () => {
    const { otherWindowUrl } = albumInvitation(ALBUM, BLOB, WORDS);
    expect(new URL(otherWindowUrl ?? "").hostname).toBe("album-guest.httpeers.net");
    expect(albumInvitation(new URL("https://x.example/"), BLOB, WORDS).otherWindowUrl).toBeNull();
  });
});

describe("what the page shows", () => {
  it("its own album, or the start of one, when there is no link", () => {
    expect(readVisit(ALBUM)).toEqual({ kind: "own" });
  });

  it("the album in the link, before the one it was in", () => {
    rememberJoined({ hubPeerId: "another" });
    expect(readVisit(link())).toEqual({
      kind: "joined",
      invited: true,
      album: { ...WORDS, hubPeerId: HUB },
    });
  });

  it("the album it joined, next time", () => {
    rememberJoined({ hubPeerId: HUB, ...WORDS });
    expect(readVisit(ALBUM)).toMatchObject({ kind: "joined", invited: false });
  });

  it("its own album for its own link", () => {
    rememberOwnHub(HUB);
    expect(readVisit(link())).toEqual({ kind: "own" });
  });

  it("says when a link is damaged", () => {
    expect(readVisit(new URL("https://album.httpeers.net/#join=abc"))).toEqual({ kind: "damaged" });
  });
});

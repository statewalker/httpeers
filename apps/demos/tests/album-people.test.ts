import type { MeshView } from "@statewalker/httpeers-core";
import { describe, expect, it } from "vitest";
import { lookAgain, type Person, peersToAsk } from "../src/album/people.js";
import type { ImageInfo } from "../src/shared/images.js";

const photo = (id: string) => ({ id, title: id }) as ImageInfo;
const own = { peerId: "carol", name: "Carol", photos: [photo("c1")] };

function view(members: string[], names: Record<string, string>): MeshView {
  return {
    members: members.map((peerId) => ({ peerId, roles: ["member"], online: true, addrs: [] })),
    advertisements: Object.entries(names).map(([peerId, title]) => ({
      peerId,
      id: "photos",
      kind: "images",
      title,
    })),
  } as unknown as MeshView;
}
const everyone = view(["ben", "carol"], { anna: "Anna", ben: "Ben", carol: "Carol" });
const look = (
  before: Person[],
  mesh: MeshView,
  lists: Record<string, ImageInfo[] | null>,
): Person[] =>
  lookAgain(before, own, { view: mesh, hubPeerId: "anna", lists: new Map(Object.entries(lists)) });

describe("the people in the album", () => {
  it("asks everyone who shows photos, but not this page", () => {
    expect(peersToAsk(everyone, "carol")).toEqual(["anna", "ben"]);
  });

  it("puts this person first, then whoever started it", () => {
    const people = look([], everyone, { ben: [photo("b1")], anna: [] });
    expect(people.map((p) => [p.name, p.self, p.host])).toEqual([
      ["Carol", true, false],
      ["Anna", false, true],
      ["Ben", false, false],
    ]);
  });

  it("keeps the photos of somebody who closed the page", () => {
    const before = look([], everyone, { ben: [photo("b1")], anna: [] });
    // The mesh stops advertising for them, too: the name is the remembered one.
    const after = look(before, view(["ben", "carol"], { anna: "Anna" }), { anna: [] });
    expect(after.find((p) => p.peerId === "ben")).toMatchObject({
      name: "Ben",
      online: false,
      photos: [photo("b1")],
    });
  });

  it("drops somebody who was removed, photos included", () => {
    const before = look([], everyone, { ben: [photo("b1")], anna: [] });
    const after = look(before, view(["carol"], { anna: "Anna" }), { anna: [] });
    expect(after.map((p) => p.name)).toEqual(["Carol", "Anna"]);
  });

  it("waits for a name before showing a newcomer", () => {
    expect(look([], view(["ben", "carol"], { anna: "Anna" }), { anna: [] })).toHaveLength(2);
  });
});

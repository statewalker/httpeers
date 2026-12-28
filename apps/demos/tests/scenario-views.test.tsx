// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AlbumView } from "../src/album/album-view.js";
import { InviteDialog } from "../src/album/invite-dialog.js";
import { JoinAlbum } from "../src/album/join-album.js";
import type { Person } from "../src/album/people.js";
import { ComputerView } from "../src/photo/computer-view.js";
import { PhoneView } from "../src/photo/phone-view.js";
import type { ImageInfo } from "../src/shared/images.js";
import { guestMessage } from "../src/ui/guest-messages.js";

afterEach(cleanup);
const URL_ = "https://photo-guest.httpeers.net/#join=abc";
const person = (name: string, rest: Partial<Person> = {}): Person => ({
  peerId: name,
  name,
  self: false,
  host: false,
  online: true,
  photos: [{ id: "1", title: "Tram" } as ImageInfo],
  ...rest,
});

describe("photo, on the computer", () => {
  const props = { phones: 0, pictures: [], arrivals: [], problem: null };

  it("offers the code, and a way on without a phone", () => {
    const { container } = render(<ComputerView {...props} invitationUrl={URL_} />);
    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /new window/ })).toHaveAttribute("href", URL_);
  });

  it("puts the code away once a phone is there, and brings it back when asked", async () => {
    render(<ComputerView {...props} phones={1} invitationUrl={URL_} />);
    expect(screen.queryByText(/Scan this/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Connect another phone" }));
    expect(screen.getByText(/Scan this/)).toBeInTheDocument();
  });

  it("does not claim a direct connection when the relay carried the photo", async () => {
    const picture = { id: "1", url: "blob:x", type: "image/jpeg", size: 2_400_000, ms: 1300 };
    render(<ComputerView {...props} phones={1} pictures={[{ ...picture, link: "relayed" }]} />);
    expect(screen.getByText("2.4 MB in 1.3 s · passed on by the relay")).toBeInTheDocument();
    expect(screen.queryByText(/without going through the relay/)).toBeNull();
    expect(screen.getByRole("link", { name: "Download the photo" })).toHaveAttribute(
      "download",
      "photo.jpg",
    );
  });
});

describe("photo, on the phone", () => {
  const photo = { id: "1", preview: "blob:x", size: 10, status: "failed" as const };

  it("does not say it is connected right after a send failed", async () => {
    const onRetry = vi.fn();
    render(<PhoneView connected photos={[photo]} onChoose={vi.fn()} onRetry={onRetry} />);
    expect(screen.getByRole("status")).toHaveTextContent("Can't reach your computer");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledWith("1");
  });
});

describe("the album", () => {
  const props = {
    album: "Lisbon",
    host: "Anna",
    link: "connected" as const,
    onAdd: async () => [],
    onInvite: vi.fn(),
    onRemove: vi.fn(),
  };
  const people = [person("Anna", { self: true, host: true }), person("Ben", { online: false })];

  it("removes a person only after asking, and never the host", async () => {
    const onRemove = vi.fn();
    render(<AlbumView {...props} people={people} photoUrl={() => "blob:x"} onRemove={onRemove} />);
    expect(screen.queryByRole("button", { name: "Remove Anna" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Remove Ben" }));
    expect(onRemove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Remove Ben" }));
    expect(onRemove).toHaveBeenCalledWith(people[1]);
  });

  it("gives somebody who was invited the same buttons", () => {
    const seenByBen = [
      person("Ben", { self: true }),
      person("Anna", { host: true }),
      person("Carol"),
    ];
    render(<AlbumView {...props} people={seenByBen} photoUrl={() => "blob:x"} onLeave={vi.fn()} />);
    for (const name of ["Add photos", "Invite someone", "Remove Carol", "Leave this album"])
      expect(screen.getByRole("button", { name })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Remove Anna" })).toBeNull();
  });

  it("says whose page is needed when no invitation could be made", async () => {
    const onAnother = vi.fn();
    render(
      <InviteDialog
        open
        used={false}
        failed="Anna"
        invitation={null}
        onAnother={onAnother}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/through Anna's page/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onAnother).toHaveBeenCalled();
  });

  it("takes a used code off the screen", () => {
    const invitation = { id: "1", url: URL_, otherWindowUrl: null };
    render(
      <InviteDialog
        open
        used
        failed={null}
        invitation={invitation}
        onAnother={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText("Invitation link")).toBeNull();
    expect(screen.getByRole("button", { name: "New link" })).toBeInTheDocument();
  });

  it("asks for a name before joining", async () => {
    const onJoin = vi.fn();
    render(<JoinAlbum from="Anna" album="Lisbon" name="" onJoin={onJoin} />);
    await userEvent.click(screen.getByRole("button", { name: "Join the album" }));
    expect(onJoin).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText("Your name"), " Ben ");
    await userEvent.click(screen.getByRole("button", { name: "Join the album" }));
    expect(onJoin).toHaveBeenCalledWith("Ben");
  });
});

it("turns every dead end into a next step", () => {
  const message = (reason: string) =>
    guestMessage({
      state: { phase: { kind: "needs-invitation", reason, message: "why" } } as never,
      error: null,
      who: "Anna",
      onRetry: vi.fn(),
    });
  render(message("unknown-identity"));
  expect(screen.getByText("You no longer have access")).toBeInTheDocument();
  expect(screen.getByText(/Ask for a new invitation/)).toBeInTheDocument();
});

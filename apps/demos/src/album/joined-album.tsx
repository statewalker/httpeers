import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { albumRules } from "../shared/policy.js";
import { guestMessage } from "../ui/guest-messages.js";
import { MessageCard, Page } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import { useGuestSession } from "../ui/use-session.js";
import { AlbumScreen } from "./album-screen.js";
import { type Connection, removePerson } from "./connection.js";
import { JoinAlbum } from "./join-album.js";
import type { OwnPhotos } from "./own-photos.js";
import { PHOTOS_KIND } from "./people.js";
import { readSaved, save } from "./saved.js";
import { type JoinedAlbum, openOwnAlbum, rememberJoined } from "./visit.js";

/** An album somebody else started: asked for a name first, then in it like everyone else. */
export function JoinedAlbumPage({
  album: joined,
  invited,
  photos,
}: {
  album: JoinedAlbum;
  invited: boolean;
  photos: OwnPhotos;
}) {
  const [name, setName] = useState(() => readSaved("name"));
  const nameNow = useRef(name);
  const { state, error, alreadyOpen, join, retry } = useGuestSession({
    rules: albumRules,
    mounts: { "/images": photos.serve },
    advertisements: () => [{ id: "photos", kind: PHOTOS_KIND, title: nameNow.current }],
    joinAtOnce: false,
  });
  // Somebody coming back has answered already; a new link asks again.
  const [answered, setAnswered] = useState(!invited);
  const entered = useRef(false);
  useEffect(() => {
    if (!answered || entered.current) return;
    entered.current = true;
    join();
  }, [answered, join]);

  const handle = state?.phase.kind === "live" ? state.handle : null;
  useEffect(() => {
    if (handle != null) rememberJoined(joined);
  }, [handle, joined]);
  const connection = useMemo<Connection | null>(
    () =>
      handle?.baseUrl == null
        ? null
        : {
            baseUrl: handle.baseUrl,
            peerId: handle.peerId,
            hubPeerId: handle.hubPeerId,
            meshView: () => handle.meshView(),
          },
    [handle],
  );

  const host = joined.host ?? joined.from ?? "the person who started it";
  const album = joined.album ?? "Shared album";
  const ownAlbum = readSaved("album");
  let content: ReactNode = guestMessage({
    state,
    error,
    alreadyOpen,
    who: host,
    onRetry: retry,
    wayOut: (
      <Button variant="outline" onClick={openOwnAlbum}>
        {ownAlbum === "" ? "Start an album of my own" : `Open my album “${ownAlbum}”`}
      </Button>
    ),
  });
  if (content == null && !answered) {
    content = (
      <JoinAlbum
        from={joined.from}
        album={album}
        ownAlbum={ownAlbum}
        name={name}
        onJoin={(chosen) => {
          save("name", chosen);
          nameNow.current = chosen;
          setName(chosen);
          setAnswered(true);
        }}
      />
    );
  }
  if (content == null && connection == null) {
    content = (
      <MessageCard busy title={`Opening ${album}…`}>
        <p>Connecting to {host}. This usually takes a few seconds.</p>
      </MessageCard>
    );
  }
  if (content != null || connection == null) return <Page>{content}</Page>;
  return (
    <AlbumScreen
      album={album}
      host={host}
      me={name}
      photos={photos}
      connection={connection}
      onLeave={async () => {
        // Best effort: whoever started it may be gone, and leaving must still work.
        await removePerson(connection, connection.peerId).catch(() => {});
        await photos.forget().catch(() => {});
        openOwnAlbum();
      }}
    />
  );
}

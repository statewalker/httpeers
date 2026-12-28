import { useEffect, useRef, useState } from "react";
import { dropSpentInvitation, followLaterInvitations } from "../shared/invitation-link.js";
import { MessageCard, Page } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import { JoinedAlbumPage } from "./joined-album.js";
import { OwnAlbumPage } from "./own-album.js";
import { type OwnPhotos, openOwnPhotos } from "./own-photos.js";
import { readSaved, save } from "./saved.js";
import { StartAlbum } from "./start-album.js";
import { openOwnAlbum, type Visit } from "./visit.js";

/**
 * One app. How a page gets to the album differs: it opens one (`OwnAlbumPage`)
 * or is let into one (`JoinedAlbumPage`). Once there, both show `AlbumScreen`,
 * and everything on it works the same.
 */
export function AlbumApp({ visit }: { visit: Visit }) {
  const [names, setNames] = useState(() => ({ me: readSaved("name"), album: readSaved("album") }));
  const albumId = visit.kind === "joined" ? visit.album.hubPeerId : "own";
  const photos = useOwnPhotos(albumId);

  useEffect(() => {
    if (visit.kind !== "own") return;
    dropSpentInvitation(); // Their own link, opened here.
    followLaterInvitations();
  }, [visit.kind]);

  if (visit.kind === "damaged") {
    return (
      <Page>
        <MessageCard
          title="This link is incomplete"
          actions={
            <Button variant="outline" onClick={openOwnAlbum}>
              Open an album of my own
            </Button>
          }
        >
          <p>Part of it was lost on the way. Ask for it again, or scan the code instead.</p>
        </MessageCard>
      </Page>
    );
  }
  // Reading them takes milliseconds, and they must be there before anybody asks.
  if (photos == null) return <Page>{null}</Page>;
  if (visit.kind === "joined") {
    return <JoinedAlbumPage album={visit.album} invited={visit.invited} photos={photos} />;
  }
  if (names.me === "" || names.album === "") {
    return (
      <StartAlbum
        name={names.me}
        onStart={(me, album) => {
          save("name", me);
          save("album", album);
          setNames({ me, album });
        }}
      />
    );
  }
  return <OwnAlbumPage me={names.me} album={names.album} photos={photos} />;
}

function useOwnPhotos(albumId: string): OwnPhotos | null {
  const [photos, setPhotos] = useState<OwnPhotos | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void openOwnPhotos(albumId).then(setPhotos);
  }, [albumId]);
  return photos;
}

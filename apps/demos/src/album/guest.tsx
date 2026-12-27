import { type ReactNode, useEffect, useRef, useState } from "react";
import { meshRules } from "../shared/policy.js";
import type { GuestVisit } from "../shared/scenario-link.js";
import { guestMessage } from "../ui/guest-messages.js";
import { MessageCard, Page } from "../ui/parts.js";
import { useGuestSession } from "../ui/use-session.js";
import { AlbumView } from "./album-view.js";
import { JoinAlbum } from "./join-album.js";
import { type OwnPhotos, openOwnPhotos } from "./own-photos.js";
import { PHOTOS_KIND } from "./people.js";
import { readSaved, save } from "./saved.js";
import { useAlbum } from "./use-album.js";

/** Somebody with an invitation: asked first, then in the album like everyone else. */
export function Guest({ visit }: { visit: GuestVisit }) {
  const [photos, setPhotos] = useState<OwnPhotos | null>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void openOwnPhotos().then(setPhotos);
  }, []);
  // Joining serves the photos, so they are read first; it takes milliseconds.
  return photos == null ? <Page>{null}</Page> : <Visit visit={visit} photos={photos} />;
}

function Visit({ visit, photos }: { visit: GuestVisit; photos: OwnPhotos }) {
  const [name, setName] = useState(() => readSaved("name"));
  const nameNow = useRef(name);
  const { state, error, join, retry } = useGuestSession({
    rules: meshRules,
    mounts: { "/images": photos.serve },
    advertisements: () => [{ id: "photos", kind: PHOTOS_KIND, title: nameNow.current }],
    joinAtOnce: false,
  });
  // Somebody coming back has answered already; a new link asks again.
  const [answered, setAnswered] = useState(!visit.invited && name !== "");
  const returned = useRef(false);
  useEffect(() => {
    if (!answered || returned.current) return;
    returned.current = true;
    join();
  }, [answered, join]);

  const handle = state?.phase.kind === "live" ? state.handle : null;
  const { people, add } = useAlbum(
    handle?.baseUrl == null
      ? null
      : {
          baseUrl: handle.baseUrl,
          peerId: handle.peerId,
          hubPeerId: handle.hubPeerId,
          meshView: () => handle.meshView(),
        },
    { name, photos },
  );

  const from = visit.by.from ?? "the person who invited you";
  const album = visit.by.to ?? "Shared album";
  let content: ReactNode = guestMessage({ state, error, who: from, onRetry: retry });
  if (content == null && !answered) {
    content = visit.invited ? (
      <JoinAlbum
        from={visit.by.from}
        album={album}
        name={name}
        onJoin={(chosen) => {
          save("name", chosen);
          nameNow.current = chosen;
          setName(chosen);
          setAnswered(true);
        }}
      />
    ) : (
      <MessageCard title="You need an invitation">
        <p>Open this page from the link or the QR code that the other person shows you.</p>
      </MessageCard>
    );
  }
  if (content == null && handle == null) {
    content = (
      <MessageCard busy title={`Opening ${album}…`}>
        <p>Connecting to {from}. This usually takes a few seconds.</p>
      </MessageCard>
    );
  }
  if (content != null) return <Page>{content}</Page>;
  return (
    <AlbumView
      album={album}
      people={people}
      link="connected"
      photoUrl={(person, id) =>
        person.self ? photos.urlOf(id) : `${handle?.baseUrl}${person.peerId}/images/${id}`
      }
      onAdd={add}
    />
  );
}

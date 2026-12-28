import { useEffect, useRef, useState } from "react";
import { AlbumView } from "./album-view.js";
import { type Connection, invitationIsUsed, makeInvitation, removePerson } from "./connection.js";
import { InviteDialog } from "./invite-dialog.js";
import type { OwnPhotos } from "./own-photos.js";
import type { Person } from "./people.js";
import { useAlbum } from "./use-album.js";
import { type AlbumInvitation, albumInvitation } from "./visit.js";

const LOOK_AGAIN_MS = 1_500;

/** The album, for everybody in it. Nothing here asks who started it. */
export function AlbumScreen({
  album,
  host,
  me,
  photos,
  connection,
  onLeave,
}: {
  album: string;
  /** Whose page has to be open for people to come and go. */
  host: string;
  me: string;
  photos: OwnPhotos;
  /** `null` while it opens. */
  connection: Connection | null;
  /** Absent for whoever started it: they are the album. */
  onLeave?: () => void;
}) {
  const { people, add } = useAlbum(connection, { name: me, photos });
  const [inviting, setInviting] = useState(false);
  const [invitation, setInvitation] = useState<AlbumInvitation | null>(null);
  const [used, setUsed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const attempt = useRef(0);

  useEffect(() => {
    if (connection == null || invitation == null || !inviting || used) return;
    const timer = setInterval(() => {
      invitationIsUsed(connection, invitation.id).then(
        (now) => now && setUsed(true),
        () => {}, // Not known just now; ask again.
      );
    }, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [connection, invitation, inviting, used]);

  const invite = (): void => {
    if (connection == null) return;
    const mine = ++attempt.current;
    setInvitation(null);
    setUsed(false);
    setFailed(false);
    makeInvitation(connection).then(
      (blob) => {
        if (mine !== attempt.current) return;
        setInvitation(albumInvitation(new URL(location.href), blob, { from: me, host, album }));
      },
      () => mine === attempt.current && setFailed(true),
    );
  };

  const remove = (person: Person): void => {
    if (connection == null) return;
    setNotice(null);
    removePerson(connection, person.peerId).catch(() =>
      setNotice(`Could not remove ${person.name}: ${host}'s page has to be open for that.`),
    );
  };

  return (
    <>
      <AlbumView
        album={album}
        host={host}
        people={people}
        link={connection == null ? "connecting" : "connected"}
        notice={notice}
        photoUrl={(person, id) =>
          person.self ? photos.urlOf(id) : `${connection?.baseUrl}${person.peerId}/images/${id}`
        }
        onAdd={add}
        onInvite={() => {
          setInviting(true);
          invite();
        }}
        onRemove={remove}
        onLeave={onLeave}
      />
      <InviteDialog
        open={inviting}
        invitation={invitation}
        used={used}
        failed={failed ? host : null}
        onAnother={invite}
        onClose={() => setInviting(false)}
      />
    </>
  );
}

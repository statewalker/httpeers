import { useEffect, useRef, useState } from "react";
import { meshRules } from "../shared/policy.js";
import {
  AlreadyOpenError,
  type Invitation,
  type ScenarioHost,
  startScenarioHost,
} from "../shared/scenario-host.js";
import { MessageCard, Page } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import { AlbumView } from "./album-view.js";
import { InviteDialog } from "./invite-dialog.js";
import { type OwnPhotos, openOwnPhotos } from "./own-photos.js";
import { PHOTOS_KIND } from "./people.js";
import { readSaved, save } from "./saved.js";
import { StartAlbum } from "./start-album.js";
import { useAlbum } from "./use-album.js";

const LOOK_AGAIN_MS = 1_000;

/** Whoever starts the album: this page runs the hub, and shows its own photos like everyone else. */
export function Host() {
  const [names, setNames] = useState(() => ({ me: readSaved("name"), album: readSaved("album") }));
  if (names.me === "" || names.album === "") {
    return (
      <StartAlbum
        onStart={(me, album) => {
          save("name", me);
          save("album", album);
          setNames({ me, album });
        }}
      />
    );
  }
  return <OpenAlbum me={names.me} album={names.album} />;
}

function OpenAlbum({ me, album }: { me: string; album: string }) {
  const [host, setHost] = useState<ScenarioHost | null>(null);
  const [photos, setPhotos] = useState<OwnPhotos | null>(null);
  const [problem, setProblem] = useState<{ alreadyOpen: boolean; detail: string } | null>(null);
  const [inviting, setInviting] = useState(false);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [used, setUsed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const own = await openOwnPhotos();
      setPhotos(own);
      setHost(
        await startScenarioHost({
          rules: meshRules(),
          mounts: { "/images": own.serve },
          advertisements: [{ id: "photos", kind: PHOTOS_KIND, title: me }],
        }),
      );
    })().catch((err: unknown) =>
      setProblem({
        alreadyOpen: err instanceof AlreadyOpenError,
        detail: err instanceof Error ? err.message : String(err),
      }),
    );
  }, [me]);

  const { people, add } = useAlbum(
    host == null
      ? null
      : {
          baseUrl: host.baseUrl,
          peerId: host.peerId,
          hubPeerId: host.peerId,
          meshView: () => host.hub.meshView(),
        },
    { name: me, photos },
  );

  useEffect(() => {
    if (host == null || invitation == null || !inviting) return;
    const timer = setInterval(
      () => setUsed(host.hub.invitations.status(invitation.id) !== "unspent"),
      LOOK_AGAIN_MS,
    );
    return () => clearInterval(timer);
  }, [host, invitation, inviting]);

  const makeInvitation = (): void => {
    setInvitation(null);
    setUsed(false);
    host
      ?.invite({ from: me, to: album })
      .then(setInvitation, (err: unknown) =>
        setProblem({ alreadyOpen: false, detail: String(err) }),
      );
  };

  if (problem != null) {
    return (
      <Page>
        <MessageCard
          title={
            problem.alreadyOpen ? "Your album is open in another tab" : "The album could not open"
          }
          detail={problem.alreadyOpen ? undefined : problem.detail}
          actions={<Button onClick={() => location.reload()}>Try again</Button>}
        >
          <p>
            {problem.alreadyOpen
              ? "Your guests are connected to that tab. Use it, or close it and try again here."
              : "Check that you are online, then try again. Some company networks and private windows block what it needs."}
          </p>
        </MessageCard>
      </Page>
    );
  }
  return (
    <>
      <AlbumView
        album={album}
        people={people}
        link={host == null ? "connecting" : "connected"}
        photoUrl={(person, id) =>
          person.self ? photos?.urlOf(id) : `${host?.baseUrl}${person.peerId}/images/${id}`
        }
        onAdd={add}
        onInvite={() => {
          setInviting(true);
          makeInvitation();
        }}
        onRemove={(person) => host?.remove(person.peerId)}
      />
      <InviteDialog
        open={inviting}
        invitation={invitation}
        used={used}
        onAnother={makeInvitation}
        onClose={() => setInviting(false)}
      />
    </>
  );
}

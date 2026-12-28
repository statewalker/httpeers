import { useEffect, useRef, useState } from "react";
import { AlreadyOpenError } from "../shared/one-tab.js";
import { albumRules } from "../shared/policy.js";
import { type ScenarioHost, startScenarioHost } from "../shared/scenario-host.js";
import { MessageCard, Page } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import { AlbumScreen } from "./album-screen.js";
import type { Connection } from "./connection.js";
import { createDoor } from "./door.js";
import type { OwnPhotos } from "./own-photos.js";
import { PHOTOS_KIND } from "./people.js";
import { rememberOwnHub } from "./visit.js";

/** An album started here: this page also runs the hub the others meet at. */
export function OwnAlbumPage({
  me,
  album,
  photos,
}: {
  me: string;
  album: string;
  photos: OwnPhotos;
}) {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [problem, setProblem] = useState<{ alreadyOpen: boolean; detail: string } | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    let host: ScenarioHost | null = null;
    const door = createDoor({ hub: () => host });
    startScenarioHost({
      rules: albumRules(),
      mounts: { "/images": photos.serve, "/invitations": door, "/people": door },
      advertisements: [{ id: "photos", kind: PHOTOS_KIND, title: me }],
    }).then(
      (ready) => {
        host = ready;
        rememberOwnHub(ready.peerId);
        setConnection({
          baseUrl: ready.baseUrl,
          peerId: ready.peerId,
          hubPeerId: ready.peerId,
          meshView: () => ready.hub.meshView(),
        });
      },
      (err: unknown) =>
        setProblem({
          alreadyOpen: err instanceof AlreadyOpenError,
          detail: err instanceof Error ? err.message : String(err),
        }),
    );
  }, [me, photos]);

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
              ? "The others are connected to that tab. Use it, or close it and try again here."
              : "Check that you are online, then try again. Some company networks and private windows block what it needs."}
          </p>
        </MessageCard>
      </Page>
    );
  }
  return <AlbumScreen album={album} host={me} me={me} photos={photos} connection={connection} />;
}

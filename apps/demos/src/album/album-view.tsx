import { ImagePlus, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import type { ImageInfo } from "../shared/images.js";
import { cn } from "../ui/cn.js";
import {
  Confirm,
  Dot,
  HowItWorked,
  type LinkState,
  Page,
  PageTitle,
  StatusPill,
} from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import type { Person } from "./people.js";

export interface AlbumViewProps {
  album: string;
  /** Whoever started it. */
  host: string;
  /** This page's person first. */
  people: Person[];
  /** This page's own connection. */
  link: LinkState;
  photoUrl: (person: Person, photoId: string) => string | undefined;
  onAdd: (files: File[]) => Promise<string[]>;
  onInvite: () => void;
  onRemove: (person: Person) => void;
  /** Absent for whoever started the album. */
  onLeave?: () => void;
  /** Something that did not work, and why. */
  notice?: string | null;
}

const SERVE = `// Every page in the album serves its own photos.
mounts.provide("/images", async (request) => {
  return Response.json({ images: myPhotos });
});`;

const ASK = `// And asks the others for theirs, with an ordinary fetch().
const res = await fetch(\`/peers/\${ben}/images\`);
const { images } = await res.json();`;

export function AlbumView({
  album,
  host,
  people,
  link,
  photoUrl,
  onAdd,
  onInvite,
  onRemove,
  onLeave,
  notice,
}: AlbumViewProps) {
  const others = people.filter((p) => !p.self);
  const here = others.filter((p) => p.online).length;
  const total = people.reduce((sum, p) => sum + p.photos.length, 0);
  return (
    <Page
      status={
        <StatusPill state={link}>
          {link === "connecting"
            ? "Opening…"
            : here === 0
              ? "Only you are here"
              : `${here + 1} people here`}
        </StatusPill>
      }
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageTitle title={album}>
          {total === 0
            ? "Add your first photos. They stay on this device."
            : "Each photo is on the device of the person who added it."}
        </PageTitle>
        <div className="flex flex-wrap gap-2">
          <AddPhotos disabled={people.length === 0} onAdd={onAdd} />
          <Button variant="outline" disabled={link !== "connected"} onClick={onInvite}>
            <UserPlus /> Invite someone
          </Button>
        </div>
      </div>

      {notice != null && (
        <p role="alert" className="text-destructive text-sm">
          {notice}
        </p>
      )}

      {people.map((person) => (
        <PersonPhotos
          key={person.peerId}
          person={person}
          photoUrl={photoUrl}
          onRemove={person.self || person.host ? undefined : onRemove}
        />
      ))}

      {others.length > 0 && (
        <HowItWorked
          code={[
            { where: "On every device", text: SERVE },
            { where: "And from every device", text: ASK },
          ]}
          next={{ href: "/docs/access/", text: "How access is given and taken away" }}
        >
          <p>
            <strong className="text-foreground">There is no album on a server.</strong> Each page
            asks every other page for its photos, and checks who is asking before it answers.
          </p>
          <p>
            That is also the limit: when someone closes their page, their photos can't be loaded
            until they come back. {others.some((p) => p.host) ? `${host}'s` : "Your"} page is where
            people meet, so it has to stay open for anyone to join or be removed.
          </p>
        </HowItWorked>
      )}

      {onLeave != null && (
        <div>
          <Confirm
            trigger="Leave this album"
            label="Leave this album"
            title={`Leave “${album}”?`}
            action="Leave"
            onConfirm={onLeave}
          >
            You and your photos leave it, and the copies this page kept are deleted from this
            browser. To come back you need a new invitation.
          </Confirm>
        </div>
      )}
    </Page>
  );
}

function AddPhotos({
  disabled,
  onAdd,
}: {
  disabled: boolean;
  onAdd: (files: File[]) => Promise<string[]>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [problems, setProblems] = useState<string[]>([]);
  return (
    <div className="grid gap-1">
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Photos to add"
        disabled={disabled}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) void onAdd(files).then(setProblems);
        }}
      />
      <Button disabled={disabled} onClick={() => input.current?.click()}>
        <ImagePlus /> Add photos
      </Button>
      {problems.length > 0 && (
        <ul role="alert" className="max-w-64 text-destructive text-xs">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PersonPhotos({
  person,
  photoUrl,
  onRemove,
}: {
  person: Person;
  photoUrl: AlbumViewProps["photoUrl"];
  onRemove?: (person: Person) => void;
}) {
  const { name, self, online, photos } = person;
  return (
    <section aria-label={self ? "Your photos" : `${name}'s photos`} className="grid gap-3">
      <div className="flex min-h-8 items-center gap-2 border-b pb-2 text-sm">
        <Dot state={online ? "connected" : "offline"} />
        <h2 className="font-medium">{self ? `${name} (you)` : name}</h2>
        <span className="flex-1 text-muted-foreground">
          {online ? null : "is offline. Showing what was already loaded."}
        </span>
        {onRemove != null && (
          <Confirm
            trigger="Remove"
            label={`Remove ${name}`}
            title={`Remove ${name}?`}
            action={`Remove ${name}`}
            onConfirm={() => onRemove(person)}
          >
            {name} can no longer open this album, even with the page still open, and their photos
            leave it. To let them back in, send a new invitation.
          </Confirm>
        )}
      </div>
      {photos.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {self ? "Nothing from you yet." : `${name} hasn't added any photos yet.`}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {photos.map((photo) => (
            <li key={photo.id}>
              <Photo photo={photo} name={name} online={online} src={photoUrl(person, photo.id)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Photo({
  photo,
  name,
  online,
  src,
}: {
  photo: ImageInfo;
  name: string;
  online: boolean;
  src: string | undefined;
}) {
  // Asked again when the person comes back: a photo that failed is not lost.
  const [failedAt, setFailedAt] = useState<boolean | null>(null);
  const failed = failedAt != null && failedAt === online;
  return (
    <div
      className={cn(
        "aspect-square overflow-hidden rounded-lg bg-muted transition-[filter,opacity]",
        !online && "opacity-50 grayscale",
      )}
    >
      {failed || src == null ? (
        <div className="grid h-full place-content-center p-3 text-center text-muted-foreground text-xs">
          {online ? "This browser can't show this photo." : "Not loaded yet."}
        </div>
      ) : (
        <img
          src={src}
          alt={`${photo.title}, from ${name}`}
          loading="lazy"
          className="size-full object-cover"
          onError={() => setFailedAt(online)}
        />
      )}
    </div>
  );
}

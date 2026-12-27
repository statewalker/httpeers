import { Camera, Check, CircleAlert, Loader2 } from "lucide-react";
import { useRef } from "react";
import { formatSize, Page, PageTitle, StatusPill, TechnicalDetails } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";

export interface Outgoing {
  id: string;
  preview: string;
  size: number;
  status: "waiting" | "sending" | "sent" | "failed";
  detail?: string;
}

export interface PhoneViewProps {
  connected: boolean;
  /** Newest first. */
  photos: Outgoing[];
  onChoose: (files: File[]) => void;
  onRetry: (id: string) => void;
}

export function PhoneView({ connected, photos, onChoose, onRetry }: PhoneViewProps) {
  const input = useRef<HTMLInputElement>(null);
  // A send that failed knows better than a connection that has not noticed yet.
  const unreachable =
    photos.find((p) => p.status === "sent" || p.status === "failed")?.status === "failed";
  return (
    <Page
      status={
        <StatusPill state={unreachable ? "offline" : connected ? "connected" : "connecting"}>
          {unreachable
            ? "Can't reach your computer"
            : connected
              ? "Connected to your computer"
              : "Connecting…"}
        </StatusPill>
      }
    >
      <PageTitle title={photos.length === 0 ? "Send a photo to your computer" : "Send another?"}>
        It goes straight to the page open on your computer, and nowhere else.
      </PageTitle>
      {/* No `capture`: with it a phone opens the camera and hides the photos already taken. */}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-label="Photo to send"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = ""; // So the same photo can be chosen again.
          if (files.length > 0) onChoose(files);
        }}
      />
      <Button size="lg" className="h-14 w-full text-base" onClick={() => input.current?.click()}>
        <Camera className="size-5!" /> Take or choose a photo
      </Button>
      {photos.length > 0 && (
        <ul aria-live="polite" aria-label="Your photos" className="grid gap-3">
          {photos.map((photo) => (
            <li key={photo.id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
              <img
                src={photo.preview}
                alt=""
                className="size-16 rounded-md bg-muted object-cover"
              />
              <div className="grid min-w-0 flex-1 gap-1 text-sm">
                <Status photo={photo} connected={connected} />
                {photo.status === "failed" && photo.detail != null && (
                  <TechnicalDetails>{photo.detail}</TechnicalDetails>
                )}
              </div>
              {photo.status === "failed" && (
                <Button size="sm" variant="outline" onClick={() => onRetry(photo.id)}>
                  Try again
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

function Status({ photo, connected }: { photo: Outgoing; connected: boolean }) {
  switch (photo.status) {
    case "sent":
      return (
        <span className="flex items-center gap-1.5 font-medium">
          <Check aria-hidden className="size-4 text-success" /> It's on your computer
        </span>
      );
    case "failed":
      return (
        <span className="flex items-center gap-1.5">
          <CircleAlert aria-hidden className="size-4 shrink-0 text-destructive" />
          Not sent. Is the page still open on your computer?
        </span>
      );
    default:
      return (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <Loader2 aria-hidden className="size-4 animate-spin" />
          {photo.status === "waiting" && !connected ? "Waiting for your computer" : "Sending"}{" "}
          {formatSize(photo.size)}…
        </span>
      );
  }
}

import { useCallback, useEffect, useRef, useState } from "react";
import { photoRules } from "../shared/policy.js";
import { guestMessage } from "../ui/guest-messages.js";
import { Page } from "../ui/parts.js";
import { useGuestSession } from "../ui/use-session.js";
import { type Outgoing, PhoneView } from "./phone-view.js";

/** What some pickers leave out, and the inbox needs to know. */
const FALLBACK_TYPE = "image/jpeg";

/** The phone: it joins, and sends each photo to the computer's `/inbox`. */
export function Phone() {
  const { state, error, alreadyOpen, retry } = useGuestSession({
    rules: photoRules,
    joinAtOnce: true,
  });
  const [photos, setPhotos] = useState<Outgoing[]>([]);
  const files = useRef(new Map<string, File>());
  const sending = useRef(false);
  const handle = state?.phase.kind === "live" ? state.handle : null;

  const mark = useCallback((id: string, change: Partial<Outgoing>) => {
    setPhotos((all) => all.map((p) => (p.id === id ? { ...p, ...change } : p)));
  }, []);

  // One at a time, oldest first, as soon as there is somewhere to send it: a photo
  // chosen while the phone was still connecting is not lost.
  useEffect(() => {
    const next = photos.filter((p) => p.status === "waiting").at(-1);
    const file = next == null ? undefined : files.current.get(next.id);
    if (handle == null || next == null || file == null || sending.current) return;
    sending.current = true;
    mark(next.id, { status: "sending" });
    // An ordinary fetch(): this page's ServiceWorker carries it to the computer.
    fetch(`${handle.baseUrl}${handle.hubPeerId}/inbox`, {
      method: "POST",
      headers: {
        "content-type": file.type || FALLBACK_TYPE,
        "x-picture-bytes": String(file.size),
      },
      body: file,
    })
      .then(async (res) => {
        if (res.ok) return mark(next.id, { status: "sent" });
        const { error: reason } = (await res.json().catch(() => ({}))) as { error?: string };
        mark(next.id, { status: "failed", detail: `${res.status} ${reason ?? res.statusText}` });
      })
      .catch((err: unknown) => mark(next.id, { status: "failed", detail: String(err) }))
      .finally(() => {
        sending.current = false;
        setPhotos((all) => [...all]); // Look for the next one.
      });
  }, [photos, handle, mark]);

  const message = guestMessage({ state, error, alreadyOpen, who: "the computer", onRetry: retry });
  if (message != null) return <Page>{message}</Page>;
  return (
    <PhoneView
      connected={handle != null}
      photos={photos}
      onChoose={(chosen) => {
        const added = chosen.map((file): Outgoing => {
          const id = crypto.randomUUID();
          files.current.set(id, file);
          return { id, preview: URL.createObjectURL(file), size: file.size, status: "waiting" };
        });
        setPhotos((all) => [...added.reverse(), ...all]);
      }}
      onRetry={(id) => mark(id, { status: "waiting", detail: undefined })}
    />
  );
}

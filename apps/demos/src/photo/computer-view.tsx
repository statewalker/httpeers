import { Download, ImageIcon, Loader2 } from "lucide-react";
import { useState } from "react";
import type { Arrival } from "../shared/inbox.js";
import {
  CopyLink,
  formatSize,
  HowItWorked,
  LinkQr,
  MessageCard,
  OtherWindowLink,
  Page,
  PageTitle,
  StatusPill,
} from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import { Card, CardContent } from "../ui/primitives/card.js";

export interface ReceivedPicture {
  id: string;
  url: string;
  type: string;
  size: number;
  ms: number;
  link: "direct" | "relayed";
}

export interface ComputerViewProps {
  /** Absent while the page gets ready. */
  invitationUrl?: string;
  /** Phones connected right now. */
  phones: number;
  pictures: ReceivedPicture[];
  arrivals: Arrival[];
  problem: { alreadyOpen: boolean; detail: string } | null;
}

const SERVER = `// This tab answers requests at /inbox, like a server.
mounts.provide("/inbox", async (request) => {
  const photo = await request.blob();
  show(photo);
  return new Response(null, { status: 201 });
});`;

const CLIENT = `// The phone sends the photo with an ordinary fetch().
await fetch(\`/peers/\${computer}/inbox\`, {
  method: "POST",
  body: photo,
});`;

export function ComputerView({
  invitationUrl,
  phones,
  pictures,
  arrivals,
  problem,
}: ComputerViewProps) {
  const [anotherPhone, setAnotherPhone] = useState(false);
  if (problem != null) return <Problem {...problem} />;

  const connected = phones > 0;
  const something = pictures.length > 0 || arrivals.length > 0;
  const showCode = !connected || anotherPhone;
  return (
    <Page
      status={
        <StatusPill state={connected ? "connected" : "connecting"}>
          {connected
            ? phones === 1
              ? "Phone connected"
              : `${phones} phones connected`
            : invitationUrl == null
              ? "Getting ready…"
              : "Waiting for your phone"}
        </StatusPill>
      }
    >
      <PageTitle title="Send a photo from your phone to this computer">
        It goes straight from one browser to the other. No upload, no account, no app.
      </PageTitle>

      {showCode && (
        <Card className="py-6">
          <CardContent className="grid items-center gap-6 sm:grid-cols-[18rem_1fr]">
            {invitationUrl == null ? (
              <div className="grid aspect-square w-full max-w-72 place-items-center rounded-lg border bg-muted text-muted-foreground">
                <Loader2 aria-label="Making the code" className="animate-spin" />
              </div>
            ) : (
              <LinkQr url={invitationUrl} />
            )}
            <div className="grid content-center gap-3">
              <h2 className="font-semibold text-lg">Scan this with your phone's camera</h2>
              <p className="text-muted-foreground text-sm">
                Then take a photo or choose one. Keep this page open: it is what your phone talks
                to.
              </p>
              {invitationUrl != null && (
                <>
                  <OtherWindowLink url={invitationUrl}>
                    No phone at hand? Open its page in a new window
                  </OtherWindowLink>
                  <details className="text-sm">
                    <summary className="cursor-pointer text-muted-foreground">
                      Send the link instead
                    </summary>
                    <div className="mt-2">
                      <CopyLink url={invitationUrl} />
                    </div>
                  </details>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {connected && !something && (
        <p className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
          Your phone is connected. Take a photo there, and it appears here.
        </p>
      )}

      {something && (
        <section
          aria-label="Received photos"
          aria-live="polite"
          className="grid gap-4 sm:grid-cols-2"
        >
          {arrivals.map((arrival) => (
            <Arriving key={arrival.id} arrival={arrival} />
          ))}
          {pictures.map((picture) => (
            <Received key={picture.id} picture={picture} />
          ))}
        </section>
      )}

      {connected && !anotherPhone && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setAnotherPhone(true)}>
            Connect another phone
          </Button>
        </div>
      )}

      {pictures.length > 0 && (
        <HowItWorked
          code={[
            { where: "On this computer", text: SERVER },
            { where: "On the phone", text: CLIENT },
          ]}
          next={{ href: "/docs/", text: "Build this yourself" }}
        >
          <p>
            <strong className="text-foreground">This tab was the server.</strong> The phone found it
            through a relay, which introduces the two browsers. The photo then travelled encrypted
            between them
            {pictures[0]?.link === "relayed"
              ? "; a direct connection was not possible here, so the relay passed it on without being able to read it."
              : ", without going through the relay."}
          </p>
          <p>The code you scanned let in one phone, once. Photos here disappear with this tab.</p>
        </HowItWorked>
      )}
    </Page>
  );
}

function Problem({ alreadyOpen, detail }: { alreadyOpen: boolean; detail: string }) {
  return (
    <Page>
      {alreadyOpen ? (
        <MessageCard title="This demo is open in another tab">
          <p>Your phone talks to that tab. Use it, or close it and reload this one.</p>
        </MessageCard>
      ) : (
        <MessageCard
          title="This demo could not start"
          detail={detail}
          actions={<Button onClick={() => location.reload()}>Try again</Button>}
        >
          <p>
            Check that you are online, then try again. Some company networks and private windows
            block what it needs.
          </p>
        </MessageCard>
      )}
    </Page>
  );
}

function Arriving({ arrival }: { arrival: Arrival }) {
  const percent =
    arrival.total == null ? undefined : Math.round((arrival.received / arrival.total) * 100);
  return (
    <div className="grid aspect-[4/3] place-content-center gap-2 rounded-xl border bg-card p-6 text-center text-sm">
      <span>Receiving a photo… {formatSize(arrival.received)}</span>
      <progress
        aria-label="Photo received"
        className="h-1.5 w-40 accent-primary"
        max={100}
        value={percent}
      />
    </div>
  );
}

function Received({ picture }: { picture: ReceivedPicture }) {
  const [undrawable, setUndrawable] = useState(false);
  const seconds = Math.max(0.1, picture.ms / 1000).toFixed(1);
  return (
    <figure className="overflow-hidden rounded-xl border bg-card">
      {undrawable ? (
        <div className="grid aspect-[4/3] place-content-center justify-items-center gap-2 bg-muted p-6 text-center text-muted-foreground text-sm">
          <ImageIcon aria-hidden />
          This browser can't show this kind of photo, but it arrived. Download it to open it.
        </div>
      ) : (
        <img
          src={picture.url}
          alt="Received from your phone"
          className="aspect-[4/3] w-full bg-muted object-contain"
          onError={() => setUndrawable(true)}
        />
      )}
      <figcaption className="flex items-center justify-between gap-3 border-t p-3 text-sm">
        <span>
          <span className="block font-medium">Received from your phone</span>
          <span className="text-muted-foreground text-xs">
            {formatSize(picture.size)} in {seconds} s ·{" "}
            {picture.link === "direct" ? "direct connection" : "passed on by the relay"}
          </span>
        </span>
        <Button asChild variant="outline" size="icon" className="shrink-0">
          <a
            href={picture.url}
            download={`photo.${picture.type.slice("image/".length).replace("jpeg", "jpg")}`}
            aria-label="Download the photo"
          >
            <Download />
          </a>
        </Button>
      </figcaption>
    </figure>
  );
}

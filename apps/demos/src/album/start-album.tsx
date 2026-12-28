import { useState } from "react";
import { Field, Page, PageTitle } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import { Card, CardContent } from "../ui/primitives/card.js";
import { Input } from "../ui/primitives/input.js";

const MAX_NAME = 40;

export function StartAlbum({
  name,
  onStart,
}: {
  name: string;
  onStart: (me: string, album: string) => void;
}) {
  const [me, setMe] = useState(name);
  const [album, setAlbum] = useState("Holiday photos");
  const [asked, setAsked] = useState(false);
  const missing = (value: string, words: string) =>
    asked && value.trim() === "" ? words : undefined;
  return (
    <Page>
      <PageTitle title="Share a photo album without a cloud">
        Everyone's photos stay on their own device, and appear together for the people you invite.
        No upload, no account.
      </PageTitle>
      <Card className="w-full max-w-md">
        <CardContent>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              setAsked(true);
              if (me.trim() !== "" && album.trim() !== "") onStart(me.trim(), album.trim());
            }}
          >
            <Field
              id="me"
              label="Your name"
              hint="The others see it beside your photos."
              error={missing(me, "Type your name first.")}
            >
              <Input
                id="me"
                value={me}
                maxLength={MAX_NAME}
                autoComplete="given-name"
                aria-describedby="me-hint"
                aria-invalid={missing(me, "") != null}
                onChange={(e) => setMe(e.target.value)}
              />
            </Field>
            <Field
              id="album"
              label="Album"
              hint="You can invite people once it is open."
              error={missing(album, "Give the album a name.")}
            >
              <Input
                id="album"
                value={album}
                maxLength={MAX_NAME}
                aria-describedby="album-hint"
                aria-invalid={missing(album, "") != null}
                onChange={(e) => setAlbum(e.target.value)}
              />
            </Field>
            <Button type="submit" size="lg">
              Open the album
            </Button>
          </form>
        </CardContent>
      </Card>
    </Page>
  );
}

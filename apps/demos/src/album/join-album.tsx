import { Lock } from "lucide-react";
import { useState } from "react";
import { Field } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../ui/primitives/card.js";
import { Input } from "../ui/primitives/input.js";

export function JoinAlbum({
  from,
  album,
  ownAlbum = "",
  name: known,
  onJoin,
}: {
  from?: string;
  album: string;
  /** The album this browser already runs, if any. */
  ownAlbum?: string;
  name: string;
  onJoin: (name: string) => void;
}) {
  const [name, setName] = useState(known);
  const [asked, setAsked] = useState(false);
  const error = asked && name.trim() === "" ? "Type your name first." : undefined;
  return (
    <Card className="mx-auto my-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>
          {from == null ? `You are invited to “${album}”` : `${from} invited you to “${album}”`}
        </CardTitle>
        <CardDescription>
          See the album, add your own photos, and invite others. There is nothing to install.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setAsked(true);
            if (name.trim() !== "") onJoin(name.trim());
          }}
        >
          <Field
            id="guest"
            label="Your name"
            hint="The others see it beside your photos."
            error={error}
          >
            <Input
              id="guest"
              value={name}
              maxLength={40}
              autoComplete="given-name"
              aria-describedby="guest-hint"
              aria-invalid={error != null}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Button type="submit" size="lg">
            Join the album
          </Button>
          <p className="flex items-start gap-2 text-muted-foreground text-xs">
            <Lock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
            Your photos stay on this device. Only people in the album can see them, over an
            encrypted connection.
          </p>
          {ownAlbum !== "" && (
            <p className="text-muted-foreground text-xs">
              Your own album “{ownAlbum}” closes while you are in this one. Leave this one to open
              it again.
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

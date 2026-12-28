/**
 * The pieces the scenario pages share.
 *
 * The patterns (one person per link, the QR code beside a link to copy, a dot
 * and a word for a connection, an end page that always says what to do next, a
 * confirmation that says what will happen) come from the Storybook prototypes
 * in statewalker-sandbox (`apps/peershare-ui-protos`, MIT).
 */

import { qrSvg } from "@statewalker/httpeers-qr";
import { Check, ChevronRight, Copy, ExternalLink, Loader2 } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { cn } from "./cn.js";
import { Button } from "./primitives/button.js";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./primitives/card.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./primitives/dialog.js";
import { Input } from "./primitives/input.js";
import { Label } from "./primitives/label.js";

const SITE = "https://httpeers.com";

export type LinkState = "connected" | "connecting" | "offline";

const DOT: Record<LinkState, string> = {
  connected: "bg-success",
  connecting: "bg-warning animate-pulse",
  offline: "bg-muted-foreground/40",
};

export function Dot({ state }: { state: LinkState }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[state])} />;
}

/** A connection in words, with its colour beside them and never alone. */
export function StatusPill({ state, children }: { state: LinkState; children: ReactNode }) {
  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 rounded-full bg-secondary px-3 py-1 text-secondary-foreground text-xs"
    >
      <Dot state={state} />
      {children}
    </span>
  );
}

export function Page({ status, children }: { status?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-3xl flex-col px-4">
      <header className="flex h-14 items-center justify-between gap-3">
        <a href={SITE} className="font-semibold text-sm">
          http<span className="text-primary">eers</span>
          <span className="font-normal text-muted-foreground"> demo</span>
        </a>
        {status}
      </header>
      <main className="flex flex-1 flex-col gap-6 py-6">{children}</main>
      <footer className="flex flex-wrap gap-x-4 gap-y-1 py-6 text-muted-foreground text-xs">
        <a className="underline-offset-4 hover:underline" href={`${SITE}/examples/`}>
          More examples
        </a>
        <a className="underline-offset-4 hover:underline" href={`${SITE}/docs/security/`}>
          Is it safe?
        </a>
        <a className="underline-offset-4 hover:underline" href="/reset.html">
          Start over
        </a>
      </footer>
    </div>
  );
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="grid gap-2">
      <h1 className="text-balance font-semibold text-2xl tracking-tight sm:text-3xl">{title}</h1>
      {children != null && <p className="max-w-prose text-muted-foreground">{children}</p>}
    </div>
  );
}

/** One centred card: an invitation, a wait, or the end of a visit with what to do next. */
export function MessageCard({
  title,
  detail,
  busy = false,
  actions,
  children,
}: {
  title: string;
  /** The original error, for whoever has to diagnose it. */
  detail?: string;
  busy?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Card className="mx-auto my-auto w-full max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {busy && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {title}
        </CardTitle>
        {children != null && <CardDescription className="grid gap-2">{children}</CardDescription>}
      </CardHeader>
      {detail != null && (
        <CardContent>
          <TechnicalDetails>{detail}</TechnicalDetails>
        </CardContent>
      )}
      {actions != null && <CardFooter>{actions}</CardFooter>}
    </Card>
  );
}

export function TechnicalDetails({ children }: { children: ReactNode }) {
  return (
    <details className="text-muted-foreground text-xs">
      <summary className="cursor-pointer">Technical details</summary>
      <code className="mt-1 block whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</code>
    </details>
  );
}

/**
 * The link as a QR code, which a phone's camera app opens. The SVG is built
 * here from the link (modules only, no text), so inserting it is safe.
 */
export function LinkQr({ url }: { url: string }) {
  const svg = useMemo(() => qrSvg(url), [url]);
  return (
    <div
      className="w-full max-w-72 overflow-hidden rounded-lg border bg-white [&>svg]:block [&>svg]:h-auto [&>svg]:w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function CopyLink({ url }: { url: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="grid gap-1">
      <div className="flex gap-2">
        <Input
          readOnly
          value={url}
          aria-label="Invitation link"
          className="font-mono text-xs"
          onFocus={(e) => e.target.select()}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="shrink-0"
          aria-label="Copy the link"
          onClick={() => {
            // Refused without a permission or a secure context: say so, the text can be selected.
            Promise.resolve()
              .then(() => navigator.clipboard.writeText(url))
              .then(
                () => setState("copied"),
                () => setState("failed"),
              );
          }}
        >
          {state === "copied" ? <Check /> : <Copy />}
        </Button>
      </div>
      <p aria-live="polite" className="min-h-4 text-muted-foreground text-xs">
        {state === "copied" && "Copied."}
        {state === "failed" && "Could not copy: select the link and copy it."}
      </p>
    </div>
  );
}

/** For a visitor with one device: the guest's page lives on another origin, so a window will do. */
export function OtherWindowLink({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 text-primary text-sm underline-offset-4 hover:underline"
    >
      {children} <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <p
        id={`${id}-hint`}
        role={error == null ? undefined : "alert"}
        className={cn("text-xs", error == null ? "text-muted-foreground" : "text-destructive")}
      >
        {error ?? hint}
      </p>
    </div>
  );
}

/** A destructive action behind a question that says what will happen. */
export function Confirm({
  trigger,
  label,
  title,
  children,
  action,
  onConfirm,
}: {
  trigger: string;
  /** The trigger's accessible name, when several on the page read the same. */
  label?: string;
  title: string;
  children: ReactNode;
  action: string;
  onConfirm: () => void;
}) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" aria-label={label}>
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent role="alertdialog" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <DialogClose asChild>
            <Button variant="destructive" onClick={onConfirm}>
              {action}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What just happened, and the code that did it. Closed until the visitor is curious. */
export function HowItWorked({
  children,
  code,
  next,
}: {
  children: ReactNode;
  code: ReadonlyArray<{ where: string; text: string }>;
  next: { href: string; text: string };
}) {
  return (
    <details className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-4 font-medium text-sm [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 transition-transform group-open:rotate-90" />
        How it worked
      </summary>
      <div className="grid gap-4 px-4 pb-4 text-sm">
        <div className="grid max-w-prose gap-2 text-muted-foreground">{children}</div>
        {code.map(({ where, text }) => (
          <figure key={where} className="grid min-w-0 gap-1.5">
            <figcaption className="text-muted-foreground text-xs">{where}</figcaption>
            <pre className="overflow-x-auto rounded-lg bg-code p-3 text-code-foreground text-xs leading-relaxed">
              <code>{text}</code>
            </pre>
          </figure>
        ))}
        <a className="text-primary underline-offset-4 hover:underline" href={`${SITE}${next.href}`}>
          {next.text}
        </a>
      </div>
    </details>
  );
}

/** "2.4 MB", "310 KB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

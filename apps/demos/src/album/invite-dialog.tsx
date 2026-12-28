import { Loader2 } from "lucide-react";
import { CopyLink, LinkQr, OtherWindowLink } from "../ui/parts.js";
import { Button } from "../ui/primitives/button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/primitives/dialog.js";
import type { AlbumInvitation } from "./visit.js";

export interface InviteDialogProps {
  open: boolean;
  /** `null` while it is being made. */
  invitation: AlbumInvitation | null;
  /** Somebody joined with it, or its time ran out. */
  used: boolean;
  /** It could not be made: whose page has to be open for that. */
  failed: string | null;
  onAnother: () => void;
  onClose: () => void;
}

export function InviteDialog({
  open,
  invitation,
  used,
  failed,
  onAnother,
  onClose,
}: InviteDialogProps) {
  const over = used || failed != null;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {failed != null
              ? "No link just now"
              : used
                ? "This link has been used"
                : "Invite one person"}
          </DialogTitle>
          <DialogDescription>
            {failed != null
              ? `New people come in through ${failed}'s page, and it did not answer. Try again once it is open.`
              : used
                ? "It let one person in, or its time ran out. Make a new one for the next person."
                : "They scan the code or open the link. It lets one person in, once, within 30 minutes."}
          </DialogDescription>
        </DialogHeader>
        {!over &&
          (invitation == null ? (
            <div className="grid h-64 place-items-center text-muted-foreground">
              <Loader2 aria-label="Making the link" className="animate-spin" />
            </div>
          ) : (
            <div className="grid min-w-0 justify-items-center gap-4">
              <LinkQr url={invitation.url} />
              <div className="w-full min-w-0">
                <CopyLink url={invitation.url} />
              </div>
              {invitation.otherWindowUrl != null && (
                <OtherWindowLink url={invitation.otherWindowUrl}>
                  On your own? Be the next person in a new window
                </OtherWindowLink>
              )}
            </div>
          ))}
        <DialogFooter>
          {over && <Button onClick={onAnother}>{used ? "New link" : "Try again"}</Button>}
          <Button variant={over ? "outline" : "default"} onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

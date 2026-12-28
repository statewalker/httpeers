import { Loader2 } from "lucide-react";
import type { Invitation } from "../shared/scenario-host.js";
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

export interface InviteDialogProps {
  open: boolean;
  /** `null` while it is being made. */
  invitation: Invitation | null;
  /** Somebody joined with it, or its time ran out. */
  used: boolean;
  onAnother: () => void;
  onClose: () => void;
}

export function InviteDialog({ open, invitation, used, onAnother, onClose }: InviteDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{used ? "This link has been used" : "Invite one person"}</DialogTitle>
          <DialogDescription>
            {used
              ? "It let one person in, or its time ran out. Make a new one for the next person."
              : "They scan the code or open the link. It lets one person in, once, within 30 minutes."}
          </DialogDescription>
        </DialogHeader>
        {!used &&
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
              <OtherWindowLink url={invitation.url}>
                On your own? Play the guest in a new window
              </OtherWindowLink>
            </div>
          ))}
        <DialogFooter>
          {used && <Button onClick={onAnother}>New link</Button>}
          <Button variant={used ? "outline" : "default"} onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

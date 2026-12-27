import type { SessionState } from "@statewalker/httpeers-member";
import type { ReactNode } from "react";
import { MessageCard } from "./parts.js";
import { Button } from "./primitives/button.js";

/**
 * The card for a guest who cannot take part right now, or `null` when they can
 * (or are on their way in). Every one says what to do next.
 */
export function guestMessage({
  state,
  error,
  who,
  onRetry,
}: {
  state: SessionState | null;
  error: string | null;
  /** Whose invitation it was: "Anna", or "the computer". */
  who: string;
  onRetry: () => void;
}): ReactNode | null {
  if (error != null) {
    return (
      <MessageCard
        title="This demo could not start"
        detail={error}
        actions={<Button onClick={() => location.reload()}>Try again</Button>}
      >
        <p>Check that you are online, then try again.</p>
      </MessageCard>
    );
  }
  const phase = state?.phase;
  switch (phase?.kind) {
    case "failed":
      return (
        <MessageCard
          title={`Could not reach ${who}`}
          detail={phase.detail ?? phase.message}
          actions={<Button onClick={onRetry}>Try again</Button>}
        >
          <p>{phase.message}</p>
        </MessageCard>
      );
    case "blocked":
      return (
        <MessageCard title="This page is open in another tab" detail={phase.message}>
          <p>Use that tab, or close it and reload this one.</p>
        </MessageCard>
      );
    case "needs-invitation":
      if (phase.reason === "invitation-refused" || phase.detail != null) {
        return (
          <MessageCard title="This invitation doesn't work" detail={phase.detail}>
            <p>{phase.message}</p>
          </MessageCard>
        );
      }
      if (phase.reason === "unknown-identity") {
        return (
          <MessageCard title="You no longer have access" detail={phase.message}>
            <p>Your access was removed, or the demo was started over. Ask for a new invitation.</p>
          </MessageCard>
        );
      }
      return (
        <MessageCard title="You need an invitation">
          <p>Open this page from the link or the QR code that the other person shows you.</p>
        </MessageCard>
      );
    default:
      return null;
  }
}

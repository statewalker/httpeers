/** The page is open in another tab of this browser, which already has the connection. */
export class AlreadyOpenError extends Error {}

/** A page being reloaded lets go a moment after the new one asks. */
const LET_GO_WITHIN_MS = 2_000;

/** One tab per origin: two would share an identity and take turns answering for it. */
export async function claimThisOrigin(): Promise<void> {
  if (navigator.locks == null) return;
  await new Promise<void>((resolve, reject) => {
    navigator.locks
      .request(
        "httpeers-demo-host",
        { signal: AbortSignal.timeout(LET_GO_WITHIN_MS) },
        () => new Promise(() => resolve()), // Held until the page goes away.
      )
      .catch(() => reject(new AlreadyOpenError("another tab has this page")));
  });
}

/**
 * The hub page's token for itself, kept fresh.
 *
 * It lives as long as any member's, five minutes, and a member gets a new one
 * with each heartbeat. The hub sends itself no heartbeat, so without this every
 * call it made to its members failed five minutes after the page opened
 * (statewalker/httpeers#173).
 */

/** Well inside the token's five minutes, and above a hidden tab's one timer a minute. */
export const SELF_TOKEN_REFRESH_MS = 2 * 60_000;

export interface SelfToken {
  current(): string;
  stop(): void;
}

export async function keepSelfToken(
  mint: () => Promise<string>,
  everyMs = SELF_TOKEN_REFRESH_MS,
): Promise<SelfToken> {
  let token = await mint();
  const timer = setInterval(() => {
    mint().then(
      (fresh) => {
        token = fresh;
      },
      // The old one is still good for a while, and the next tick tries again.
      (err: unknown) => console.warn("hub: could not refresh its own token:", err),
    );
  }, everyMs);
  return { current: () => token, stop: () => clearInterval(timer) };
}

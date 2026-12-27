import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { keepSelfToken } from "../src/shared/self-token.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

// #173: a hub tab older than five minutes was refused by its own guests.
it("renews the hub's own token until it is stopped", async () => {
  let n = 0;
  const token = await keepSelfToken(async () => `token-${++n}`, 1000);
  const first = token.current();
  await vi.advanceTimersByTimeAsync(1000);
  expect(token.current()).not.toBe(first);
  token.stop();
  const last = token.current();
  await vi.advanceTimersByTimeAsync(5000);
  expect(token.current()).toBe(last);
});

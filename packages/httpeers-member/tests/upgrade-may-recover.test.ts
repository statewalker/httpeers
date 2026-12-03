/**
 * Which failed WebRTC upgrades to the hub `startMember` tries once more before
 * it falls back to the relay circuit (statewalker/httpeers#180). The
 * end-to-end proof -- a member whose first upgrade fails still joins direct --
 * is the conformance suite's `upgrade-retry.test.ts`.
 */
import { ConnectionFailedError, TimeoutError, UnsupportedProtocolError } from "@libp2p/interface";
import { describe, expect, it } from "vitest";
import { upgradeMayRecover } from "../src/start-member.js";

/** libp2p core's error for a dial with nothing to dial; not exported by `@libp2p/interface`. */
class NoValidAddressesError extends Error {
  override name = "NoValidAddressesError";
}

describe("upgradeMayRecover", () => {
  it("tries again after a failure that may be gone a moment later", () => {
    expect(
      upgradeMayRecover(
        new ConnectionFailedError('RTCPeerConnection connection state became "closed"'),
      ),
    ).toBe(true);
    expect(upgradeMayRecover(new TimeoutError("the operation was aborted"))).toBe(true);
    expect(upgradeMayRecover(new Error("anything else"))).toBe(true);
  });

  it("does not try again when WebRTC cannot work on this route", () => {
    expect(
      upgradeMayRecover(
        new UnsupportedProtocolError(
          "Protocol selection failed - could not negotiate /webrtc-signaling/0.0.1",
        ),
      ),
    ).toBe(false);
    expect(
      upgradeMayRecover(new NoValidAddressesError("The dial request has no valid addresses")),
    ).toBe(false);
  });
});

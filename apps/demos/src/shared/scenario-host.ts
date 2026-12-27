/**
 * What the computer that starts a scenario does, whatever the scenario: hold
 * the identity, reach the relay, run the hub, and make invitations.
 */

import type { RuleSet } from "@statewalker/httpeers-access";
import type { FetchHandler } from "@statewalker/httpeers-core";
import { loadOrCreateIdentity } from "@statewalker/httpeers-member";
import { idbBytesBackend } from "@statewalker/httpeers-member/browser";
import { type HubHandle, startHub } from "./hub-runtime.js";
import { EDGE_KEY } from "./policy.js";
import { needsPermissiveGater, readRelayAddrs } from "./relay.js";
import { type InvitedBy, scenarioInvitation } from "./scenario-link.js";

const INVITATION_TTL_MS = 30 * 60_000;

export interface Invitation {
  id: string;
  url: string;
  expiresAt: number;
}

export interface ScenarioHost extends HubHandle {
  invite(from?: InvitedBy): Promise<Invitation>;
  /** Forget a member and stop the token it is holding. */
  remove(peerId: string): void;
}

/** The page is open in another tab of this browser, which already runs this hub. */
export class AlreadyOpenError extends Error {}

/** One hub per origin: two would share an identity and take turns answering for it. */
async function claimThisOrigin(): Promise<void> {
  if (navigator.locks == null) return;
  await new Promise<void>((resolve, reject) => {
    navigator.locks
      .request("httpeers-demo-host", { ifAvailable: true }, (lock) => {
        if (lock == null) {
          reject(new AlreadyOpenError("another tab holds the hub"));
          return;
        }
        resolve();
        return new Promise(() => {}); // Held until the page goes away.
      })
      .catch(reject);
  });
}

export async function startScenarioHost(init: {
  rules: RuleSet;
  mounts: Record<string, FetchHandler>;
  advertisements?: Array<{ id: string; kind: string; title: string }>;
}): Promise<ScenarioHost> {
  await claimThisOrigin();
  const privateKey = await loadOrCreateIdentity({ backend: idbBytesBackend() });
  const relayAddrs = await readRelayAddrs();
  const handle = await startHub({
    key: EDGE_KEY,
    privateKey,
    relayAddrs,
    rules: init.rules,
    extraMounts: init.mounts,
    ownAdvertisements: init.advertisements,
    dev: needsPermissiveGater(relayAddrs),
  });
  return {
    ...handle,
    async invite(from = {}) {
      const { id, expiresAt } = await handle.hub.invitations.create(["member"], INVITATION_TTL_MS);
      const blob = {
        invitationId: id,
        relayAddrs: [handle.relayAddr],
        hubPeerId: handle.peerId,
      };
      return { id, url: scenarioInvitation(new URL(location.href), blob, from), expiresAt };
    },
    remove(peerId) {
      handle.hub.members.remove(peerId);
      handle.hub.revocations.revoke(peerId);
    },
  };
}

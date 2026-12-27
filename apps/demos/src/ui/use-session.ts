import type { FetchHandler } from "@statewalker/httpeers-core";
import { createMounts } from "@statewalker/httpeers-core";
import type { PeerSession, PeerSessionInit, SessionState } from "@statewalker/httpeers-member";
import { createSession } from "@statewalker/httpeers-member/browser";
import { useEffect, useRef, useState } from "react";
import { dropSpentInvitation, followLaterInvitations } from "../shared/invitation-link.js";
import { EDGE_KEY } from "../shared/policy.js";
import { needsPermissiveGater, readRelayAddrs } from "../shared/relay.js";

/** How often the page looks again at what a heartbeat may have changed. */
const LOOK_AGAIN_MS = 2_000;

export interface GuestSessionInit {
  rules: () => PeerSessionInit["rules"];
  mounts?: Record<string, FetchHandler>;
  advertisements?: PeerSessionInit["advertisements"];
  /** `false` waits for `join`: the guest is asked first. */
  joinAtOnce: boolean;
}

export interface GuestSession {
  state: SessionState | null;
  /** The page could not even begin: the relay's address did not load, say. */
  error: string | null;
  /** Use the invitation in this page's address. */
  join(): void;
  retry(): void;
}

/** A guest's session for the life of the page. `init` is read once. */
export function useGuestSession(init: GuestSessionInit): GuestSession {
  const [state, setState] = useState<SessionState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const session = useRef<Promise<PeerSession> | null>(null);
  const first = useRef(init);

  useEffect(() => {
    // StrictMode runs effects twice; two sessions would be two nodes on one identity.
    if (session.current != null) return;
    const { rules, mounts, advertisements, joinAtOnce } = first.current;
    const begin = async (): Promise<PeerSession> => {
      const relayAddrs = await readRelayAddrs();
      const table = createMounts();
      for (const [path, handler] of Object.entries(mounts ?? {})) table.provide(path, handler);
      const created = createSession({
        key: EDGE_KEY,
        mounts: table,
        rules: rules(),
        advertisements,
        dev: needsPermissiveGater(relayAddrs),
        serviceWorkerUrl: "/sw.js",
        // Asked first: the invitation stays in the address until `join`.
        ...(joinAtOnce ? {} : { search: "", hash: "" }),
        readDeploymentConfig: async () => null,
        onChange: (next) => {
          setState(next);
          if (next.phase.kind === "live") dropSpentInvitation();
        },
      });
      followLaterInvitations();
      return created;
    };
    session.current = begin();
    session.current.then(
      async (created) => {
        if (joinAtOnce) await created.start();
      },
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      session.current?.then(
        (s) => setState((shown) => (shown == null ? shown : s.state())),
        () => {},
      );
    }, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, []);

  const withSession = (act: (s: PeerSession) => Promise<void>) => (): void => {
    session.current?.then(act).catch((err: unknown) => setError(String(err)));
  };
  return {
    state,
    error,
    // With no link left this resumes: a guest coming back is still a member.
    join: withSession((s) => (location.hash.includes("=") ? s.join(location.href) : s.start())),
    retry: withSession((s) => s.reconnect()),
  };
}

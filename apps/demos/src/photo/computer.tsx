import { classifyConnection } from "@statewalker/httpeers-member";
import { useEffect, useReducer, useRef, useState } from "react";
import { type Arrival, createInbox, type Picture } from "../shared/inbox.js";
import { AlreadyOpenError } from "../shared/one-tab.js";
import { photoRules } from "../shared/policy.js";
import { type Invitation, type ScenarioHost, startScenarioHost } from "../shared/scenario-host.js";
import { ComputerView, type ReceivedPicture } from "./computer-view.js";

const LOOK_AGAIN_MS = 1_000;

interface Received {
  pictures: ReceivedPicture[];
  arrivals: Arrival[];
}

type Change =
  | { kind: "progress"; arrival: Arrival }
  | { kind: "picture"; picture: ReceivedPicture }
  | { kind: "abandoned"; id: string };

export function received(state: Received, change: Change): Received {
  const without = (id: string) => state.arrivals.filter((a) => a.id !== id);
  switch (change.kind) {
    case "progress": {
      const known = state.arrivals.some((a) => a.id === change.arrival.id);
      return {
        ...state,
        arrivals: known
          ? state.arrivals.map((a) => (a.id === change.arrival.id ? change.arrival : a))
          : [...state.arrivals, change.arrival],
      };
    }
    case "picture":
      return {
        pictures: [change.picture, ...state.pictures],
        arrivals: without(change.picture.id),
      };
    case "abandoned":
      return { ...state, arrivals: without(change.id) };
  }
}

/** The computer: it runs the hub, serves `/inbox`, and shows what arrives. */
export function Computer() {
  const host = useRef<ScenarioHost | null>(null);
  const started = useRef(false);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [phones, setPhones] = useState(0);
  const [problem, setProblem] = useState<{ alreadyOpen: boolean; detail: string } | null>(null);
  const [{ pictures, arrivals }, change] = useReducer(received, { pictures: [], arrivals: [] });

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const linkTo = (peerId: string): "direct" | "relayed" => {
      const connections = host.current?.node.getConnections() ?? [];
      const kind = classifyConnection(
        connections
          .filter((c) => c.remotePeer.toString() === peerId)
          .map((c) => c.remoteAddr.toString()),
      );
      return kind === "relayed" ? "relayed" : "direct";
    };
    const inbox = createInbox({
      onProgress: (arrival) => change({ kind: "progress", arrival }),
      onPicture: ({ id, from, blob, ms }: Picture) =>
        change({
          kind: "picture",
          picture: {
            id,
            url: URL.createObjectURL(blob),
            type: blob.type,
            size: blob.size,
            ms,
            link: linkTo(from),
          },
        }),
      onAbandoned: (id) => change({ kind: "abandoned", id }),
    });
    startScenarioHost({ rules: photoRules(), mounts: { "/inbox": inbox } }).then(
      async (ready) => {
        host.current = ready;
        setInvitation(await ready.invite());
      },
      (err: unknown) =>
        setProblem({
          alreadyOpen: err instanceof AlreadyOpenError,
          detail: err instanceof Error ? err.message : String(err),
        }),
    );
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const members = host.current?.hub.meshView().members ?? [];
      setPhones(members.filter((m) => m.online).length);
    }, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, []);

  // A code on screen must work: replace one that runs out, or that let somebody in.
  useEffect(() => {
    if (invitation == null) return;
    const timer = setInterval(() => {
      const ready = host.current;
      if (ready == null || ready.hub.invitations.status(invitation.id) === "unspent") return;
      clearInterval(timer);
      void ready.invite().then(setInvitation);
    }, LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [invitation]);

  return (
    <ComputerView
      invitationUrl={invitation?.url}
      phones={phones}
      pictures={pictures}
      arrivals={arrivals}
      problem={problem}
    />
  );
}

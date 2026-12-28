/**
 * This deployment's rules, in Datalog.
 *
 * APP POLICY, NOT LIBRARY DEFAULT. `httpeers-access` deliberately ships no
 * `DEFAULT_RULES`: the one it used to export derived `std:` capabilities for a
 * demo mount and no `app:` capability at all, so every caller who reached for
 * it as a starting point mounted an application under it and got a permanent
 * silent denial. Rules are a parameter, and these are this app's.
 *
 * POLICY NAMES CAPABILITIES, NEVER ROLES. `std:` is the mesh protocol's own
 * prefix; anything this application invents takes `app:`.
 *
 * Built lazily and memoised: `ruleSet()` parses and validates the Datalog, and
 * a page that never evaluates a policy should not pay for that at load.
 */

import { type RuleSet, ruleSet } from "@statewalker/httpeers-access";

let built: RuleSet | undefined;

/** The mesh's rules. Memoised, so the cost is paid once. */
export function meshRules(): RuleSet {
  built ??= ruleSet({
    version: 1,
    rules: [
      // Mesh protocol capabilities every member needs to participate at all.
      'capability("std:mesh.read")      <- role("member");',
      'capability("std:presence.write") <- role("member");',
      // What this application's own services are gated on.
      'capability("app:images.read")    <- role("member");',
      'capability("app:search.query")   <- role("member");',
      'capability("app:proxy.use")      <- role("member");',
      'capability("app:spa.read")       <- role("member");',
      // Admin implies member -- transitivity is what a rule does, so there is no
      // separate `implies` feature to maintain.
      'capability("std:mesh.admin")     <- role("admin");',
      'role("member")                   <- role("admin");',
      // Present but granting nothing of its own: a member the mesh view hides.
      'role("member")                   <- role("hidden");',
    ],
    policies: [
      'allow if capability("std:mesh.read"), resource("/.well-known")' +
        ' or capability("std:mesh.read"), resource($r), $r.starts_with("/.well-known/");',
      'allow if capability("app:images.read"), resource($r), $r.starts_with("/images");',
      'allow if capability("app:search.query"), resource($r), $r.starts_with("/search");',
      // BOTH FORMS, and deliberately: `/proxy` is the route LISTING and
      // `/proxy/...` is a proxied call. A bare `starts_with("/proxy")` would
      // also grant `/proxying-something-else`, which is why the exact match
      // and the slash-prefixed match are written separately.
      'allow if capability("app:proxy.use"), resource("/proxy")' +
        ' or capability("app:proxy.use"), resource($r), $r.starts_with("/proxy/");',
      // The demo app a session opens (`demo-spa.ts`). Both forms, as for
      // `/proxy`: `/spa` itself and everything under `/spa/`, not `/spa-other`.
      'allow if capability("app:spa.read"), resource("/spa")' +
        ' or capability("app:spa.read"), resource($r), $r.starts_with("/spa/");',
      'allow if capability("std:mesh.admin"), resource("/admin")' +
        ' or capability("std:mesh.admin"), resource($r), $r.starts_with("/admin/");',
    ],
  });
  return built;
}

let album: RuleSet | undefined;

/**
 * The album: everyone in it is equal. Any member sees the photos, invites, and
 * removes; there is no owner's role, only the page that happens to run the hub.
 */
export function albumRules(): RuleSet {
  album ??= ruleSet({
    version: 1,
    rules: [
      'capability("std:mesh.read")      <- role("member");',
      'capability("std:presence.write") <- role("member");',
      'capability("app:images.read")    <- role("member");',
      'capability("app:people.invite")  <- role("member");',
      'capability("app:people.remove")  <- role("member");',
      'capability("std:mesh.admin")     <- role("admin");',
      'role("member")                   <- role("admin");',
    ],
    policies: [
      'allow if capability("std:mesh.read"), resource("/.well-known")' +
        ' or capability("std:mesh.read"), resource($r), $r.starts_with("/.well-known/");',
      'allow if capability("app:images.read"), resource("/images")' +
        ' or capability("app:images.read"), resource($r), $r.starts_with("/images/");',
      'allow if capability("app:people.invite"), resource("/invitations"), operation("POST")' +
        ' or capability("app:people.invite"), resource($r), $r.starts_with("/invitations/"), operation("GET");',
      'allow if capability("app:people.remove"), resource($r), $r.starts_with("/people/"), operation("DELETE");',
      'allow if capability("std:mesh.admin"), resource("/admin")' +
        ' or capability("std:mesh.admin"), resource($r), $r.starts_with("/admin/");',
    ],
  });
  return album;
}

/** The mount-prefix first segment, and the ServiceWorker adapter key. One per origin. */
export const EDGE_KEY = "peers";

let photo: RuleSet | undefined;

/** The photo scenario: a member may put a picture in the computer's inbox, and read nothing. */
export function photoRules(): RuleSet {
  photo ??= ruleSet({
    version: 1,
    rules: [
      'capability("std:mesh.read")      <- role("member");',
      'capability("std:presence.write") <- role("member");',
      'capability("app:inbox.send")     <- role("member");',
      'capability("std:mesh.admin")     <- role("admin");',
      'role("member")                   <- role("admin");',
    ],
    policies: [
      'allow if capability("std:mesh.read"), resource("/.well-known")' +
        ' or capability("std:mesh.read"), resource($r), $r.starts_with("/.well-known/");',
      'allow if capability("app:inbox.send"), resource("/inbox"), operation("POST");',
      'allow if capability("std:mesh.admin"), resource("/admin")' +
        ' or capability("std:mesh.admin"), resource($r), $r.starts_with("/admin/");',
    ],
  });
  return photo;
}

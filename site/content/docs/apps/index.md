---
title: Apps
description: The services an httpeers mesh runs on and the pages that use it, each a container image or a static site built from the repository.
---

The apps are the services the mesh needs to exist and the pages that run on them. None is
published to npm: each ships as a container image or a static site. Each page says how to run the
app on your machine.

| App | What it is |
| --- | --- |
| [Circuit relay](/docs/apps/relay/) | A libp2p Circuit Relay v2 server (`relay.httpeers.net`), so browser peers can be reached. Member of no mesh. |
| [Static-site host](/docs/apps/sites/) | One site per storage prefix of an S3 bucket, chosen by the `Host` header (`*.httpeers.net`). This site is served by it. |
| [Session shell](/docs/apps/session-shell/) | The empty session every `<random>.p.httpeers.net` serves: an origin of its own for running a peer's app isolated. |
| [Hub daemon](/docs/apps/hub/) | A hub as a Node process: identity, rules, service modules and an admin UI. |
| [LLM appliance](/docs/apps/llm-appliance/) | The hub daemon with LiteLLM, Postgres and Traefik: an OpenAI-compatible API for the mesh's members, on a workstation or a server. |
| [Demo sites](/docs/apps/demos/) | The hub, images, app and proxy demos on `*.httpeers.net`, which form one mesh over the relay. |

The LLM chat page is retired; [statewalker-platform's apps](https://github.com/statewalker/statewalker-platform/tree/main/apps) (`chat`, `assistant`,
`peershare`) replace it.

The production host that serves the relay, the sites and the session shell is described in
[Deploying httpeers.net](/docs/deploy/).

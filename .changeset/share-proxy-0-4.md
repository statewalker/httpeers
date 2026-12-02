---
"@statewalker/httpeers-share": patch
---

Works with webrun-http-proxy 0.4: the Bridge still relays a Service's redirects (restated for the page) and its cookies (`forwardCookies`), and `openTunnel` accepts a `FetchHandler` that answers synchronously.

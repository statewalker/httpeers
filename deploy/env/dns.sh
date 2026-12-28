#!/bin/sh
# The DNS records of an environment, with DNSControl: ours are added or moved to the server, and no
# other record of a zone is touched (environment.mjs, dnsConfig).
#
#   GANDI_DNS_TOKEN=… CLOUDFLARE_DNS_TOKEN=… \
#     deploy/env/dns.sh preview|push <environment.json> <server's IPv4 address>
#
# preview changes nothing. push shows the same, asks, then does it. Needs Docker and Node.js.
set -eu
DNSCONTROL=ghcr.io/dnscontrol/dnscontrol:5.13.0@sha256:231b14457dd9b8c9b5ff8441cb2fe956dafa434568e63956b2c55e09b5afb8f1

command=${1:-} file=${2:-} address=${3:-}
case "$command" in preview | push) ;; *) sed -n '2,8p' "$0"; exit 2 ;; esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
node "$(dirname "$0")/env.mjs" dns "$file" --address "$address" --out "$work"
# Only for the test: other credentials, that lead to files instead of the DNS services.
if [ -n "${DNS_TEST_FOLDER:-}" ]; then cp "$DNS_TEST_FOLDER/creds.json" "$work/creds.json"; fi

dnscontrol() {
  docker run --rm -e GANDI_DNS_TOKEN -e CLOUDFLARE_DNS_TOKEN -v "$work:/dns" \
    -v "${DNS_TEST_FOLDER:-$work}:/test" "$DNSCONTROL" --no-colors "$@"
}
dnscontrol preview --full
[ "$command" = push ] || exit 0
printf 'Make these changes in the live DNS? Type yes: '
read -r answer
[ "$answer" = yes ] || { echo "nothing changed"; exit 1; }
dnscontrol push --full

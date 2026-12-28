#!/bin/sh
# dns.sh with the real DNSControl, on zone files that stand for the DNS services: our records are
# added and moved, mail and every other record stays. Needs Docker and Node.js; a few seconds.
set -eu
cd "$(dirname "$0")"
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
export DNS_TEST_FOLDER="$T" GANDI_DNS_TOKEN=unused CLOUDFLARE_DNS_TOKEN=unused
fail() { echo "SMOKE FAILED: $*" >&2; cat "$T/out" >&2; exit 1; }
run() { # <preview|push> <address>
  echo yes | ./dns.sh "$1" production.json "$2" >"$T/out" 2>&1 || fail "$1 $2"
}
records() { cat "$T"/zones/*.zone | grep -v SOA | sort; }

cat >"$T/creds.json" <<'JSON'
{ "none": { "TYPE": "NONE" },
  "gandi": { "TYPE": "BIND", "directory": "/test/zones" },
  "cloudflare": { "TYPE": "BIND", "directory": "/test/zones" } }
JSON
mkdir "$T/zones"
for zone in httpeers.net cellb.dev httpeers.com httpeers.org statewalker.com statewalker.org; do
  cat >"$T/zones/$zone.zone" <<ZONE
\$TTL 3600
@ IN SOA ns.example.net. admin.example.net. 1 3600 600 604800 1440
@ IN NS ns.example.net.
@ IN MX 10 spool.mail.example.net.
@ IN TXT "v=spf1 include:_mailcust.example.net ?all"
webmail IN CNAME webmail.example.net.
elsewhere IN A 198.51.100.7
ZONE
done
mail() { records | grep -cE 'MX|TXT|CNAME|NS|198\.51\.100\.7'; }
before=$(mail)

run preview 192.0.2.1
[ "$(grep -h -c 192.0.2.1 "$T"/zones/*.zone | sort -u)" = 0 ] || fail "the preview changed a zone"
echo no | ./dns.sh push production.json 192.0.2.1 >"$T/out" 2>&1 && fail "pushed without a yes"
grep -q 192.0.2.1 "$T"/zones/*.zone && fail "changed without a yes"
run push 192.0.2.1
names=$(node -e '
  import("./environment.mjs").then(({ dnsNames, readEnvironment }) =>
    console.log(dnsNames(readEnvironment(require("fs").readFileSync("production.json", "utf8"))).length))')
[ "$(records | grep -c 192.0.2.1)" = "$names" ] || fail "not every name leads to the server"
echo "ok: $names names lead to the server, after a yes"

run preview 192.0.2.1
grep -q '^Done. 0 corrections' "$T/out" || fail "a second preview has changes"
echo "ok: nothing left to change"

run preview 192.0.2.2
grep -q "^Done. $names corrections" "$T/out" || fail "another address does not show exactly our names"
run push 192.0.2.2
[ "$(records | grep -c 192.0.2.2)" = "$names" ] || fail "not moved"
if records | grep -q 192.0.2.1; then fail "some names stayed"; fi
[ "$(mail)" = "$before" ] || fail "mail or other records changed"
echo "ok: another address moves our names only"
echo "SMOKE OK"

#!/usr/bin/env sh
# bootstrap.sh and deploy.sh on THIS machine, as on a new server: it is prepared (twice), the edge,
# Umami and backup stacks are deployed under other names than ours, and commits that cannot work
# are refused or rolled back. About three minutes.
#
#   sudo SMOKE_ON_THIS_MACHINE=1 deploy/server/smoke-test.sh
#
# IT CREATES A USER, VOLUMES AND CONTAINERS UNDER THE REAL NAMES, and removes them. Only for a
# machine to throw away: a CI runner, a container. It refuses when one of them already exists.
set -eu
cd "$(dirname "$0")/../.."
if [ "${SMOKE_ON_THIS_MACHINE:-}" != 1 ] || [ "$(id -u)" != 0 ]; then
  echo "as root, with SMOKE_ON_THIS_MACHINE=1, on a machine to throw away" >&2
  exit 2
fi
VOLUMES="httpeers_relay_key httpeers_rustfs_data httpeers_umami_db"
for v in $VOLUMES; do
  if docker volume inspect "$v" >/dev/null 2>&1; then echo "$v exists here: not a machine to throw away" >&2; exit 2; fi
done

T=$(mktemp -d)
chmod 755 "$T"
EDGE=$T/edge LLM=$T/llm WHO=smokedeploy
REGISTRY=localhost:5055
A=$(printf 'a%.0s' $(seq 40)) B=$(printf 'b%.0s' $(seq 40)) C=$(printf 'c%.0s' $(seq 40))

as_ci() { # what CI's key would send
  su "$WHO" -s /bin/sh -c "SSH_ORIGINAL_COMMAND='$*' EDGE_REGISTRY=$REGISTRY $EDGE/bin/deploy.sh"
}
cleanup() {
  for dir in backup umami .; do (cd "$EDGE/$dir" 2>/dev/null && docker compose down -v --remove-orphans >/dev/null 2>&1) || true; done
  docker rm -fv smoke-registry >/dev/null 2>&1 || true
  # shellcheck disable=SC2086
  docker volume rm $VOLUMES >/dev/null 2>&1 || true
  docker network rm httpeers-llm_appliance >/dev/null 2>&1 || true
  userdel -r "$WHO" >/dev/null 2>&1 || true
  rm -rf "$T"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
fail() { echo "SMOKE FAILED: $*" >&2; (cd "$EDGE" && cat releases/*/caddy.log | tail -5; tail -n 40 compose.log; ss -Htanp "( sport = :80 or sport = :443 or sport = :3478 )"; docker compose ps -a && docker compose logs --tail 15) >&2 || true; exit 1; }
ok() { echo "ok: $*"; }
refused() { # <what must be said> <command to deploy.sh>
  if as_ci "$2" >"$T/out" 2>&1; then cat "$T/out"; fail "'$2' was accepted"; fi
  grep -q "$1" "$T/out" || { cat "$T/out"; fail "'$2' did not say '$1'"; }
}
publish() { # <sha> <folder with the files>
  docker build -q -f deploy/server/Dockerfile -t "$REGISTRY/httpeers-deploy:sha-$1" "$2" >/dev/null
  docker push -q "$REGISTRY/httpeers-deploy:sha-$1" >/dev/null
}
route() { docker exec httpeers_caddy wget -qO- http://127.0.0.1:2019/config/ | grep -c "$1" || true; }

# ── 1. An empty machine is prepared, and doing it again changes nothing ──
ssh-keygen -q -t ed25519 -N '' -C edge-smoke -f "$T/edge_key"
ssh-keygen -q -t ed25519 -N '' -C llm-smoke -f "$T/llm_key"
{
  for name in GANDI_BEARER_TOKEN GANDI_CELLB_BEARER_TOKEN S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY \
    UMAMI_DB_PASSWORD UMAMI_APP_SECRET LITELLM_MASTER_KEY LITELLM_SALT_KEY POSTGRES_PASSWORD \
    UI_USERNAME UI_PASSWORD ADMIN_USER ADMIN_PASSWORD ADMIN_HTPASSWD HUB_DOOR_SECRET OPENROUTER_API_KEY \
    RESTIC_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do echo "$name=smoke0123456789"; done
  echo "RESTIC_REPOSITORY=/work/repository"
} >"$T/secrets"
sed "s#/srv/edge#$EDGE#; s#/srv/llm#$LLM#" deploy/env/example.json >"$T/environment.json"
node deploy/env/env.mjs write "$T/environment.json" --secrets "$T/secrets" --out "$T/settings" >/dev/null
# Some of GitHub's machines have a service of their own on port 443.
printf 'CADDY_HTTP_PORT=18080\nCADDY_HTTPS_PORT=18443\n' >>"$T/settings/edge.env"
prepare() {
  deploy/server/bootstrap.sh --user "$WHO" --path "$EDGE" --llm-path "$LLM" --no-firewall --new-relay-key \
    --edge-key "$T/edge_key.pub" --llm-key "$T/llm_key.pub" --settings "$T/settings"
}
state() {
  find "$EDGE" "$LLM" "$(getent passwd "$WHO" | cut -d: -f6)/.ssh" -type f -exec md5sum {} +
  docker run --rm -v httpeers_relay_key:/k alpine:3.22 sh -c 'find /k -type f -exec md5sum {} +'
}
prepare >"$T/first" || { cat "$T/first"; fail "bootstrap"; }
state | sort >"$T/before"
grep -q relay.key "$T/before" || fail "no relay key"
prepare >"$T/second" || { cat "$T/second"; fail "bootstrap, the second time"; }
state | sort | diff "$T/before" - || fail "the second bootstrap changed something"
[ "$(grep -c '^restrict,command=' "$(getent passwd "$WHO" | cut -d: -f6)/.ssh/authorized_keys")" = 2 ] || fail "not two restricted keys"
[ "$(stat -c %a "$EDGE/.env")" = 600 ] || fail "the settings are readable by others"
ok "prepared, and prepared again without a change"

# ── 2. One deploy brings each stack up ──
docker run -d --name smoke-registry -p 127.0.0.1:5055:5000 registry:2 >/dev/null
cp -r deploy "$T/deploy"
i=0
until publish "$A" "$T/deploy" 2>/dev/null; do i=$((i + 1)); [ "$i" -lt 20 ] || fail "no registry"; sleep 1; done
as_ci "deploy edge $A" || fail "deploy edge"
[ "$(route relay.mesh.example.net)" -ge 1 ] || fail "Caddy does not route the example's relay"
as_ci "deploy umami $A" || fail "deploy umami"
docker network create httpeers-llm_appliance >/dev/null # the LLM appliance's, not started here
if docker image inspect ghcr.io/statewalker/httpeers-backup:latest >/dev/null 2>&1 ||
  docker pull -q ghcr.io/statewalker/httpeers-backup:latest >/dev/null; then
  as_ci "deploy backup $A" || fail "deploy backup"
fi
ok "edge, umami and backup are up"

# ── 3. What cannot work is refused, or taken back ──
mkdir "$T/broken"
echo "not { a caddyfile" >"$T/broken/Caddyfile"
printf 'FROM %s\nCOPY Caddyfile /deploy/environments/example/Caddyfile\n' "$REGISTRY/httpeers-deploy:sha-$A" >"$T/broken/Dockerfile"
docker build -q -t "$REGISTRY/httpeers-deploy:sha-$B" "$T/broken" >/dev/null
docker push -q "$REGISTRY/httpeers-deploy:sha-$B" >/dev/null
refused "Caddy refuses" "deploy edge $B"
cmp "$EDGE/Caddyfile" "$T/settings/Caddyfile" || fail "the refused Caddyfile was put in place"

# A commit whose Caddyfile is good and whose sites server does not start.
sed -i 's/"relay[.][$]/"relay2.$/' "$T/deploy/env/example.json"
grep -q relay2 "$T/deploy/env/example.json" || fail "the example's relay was not renamed"
sed 's/SITES_PORT: "3000"/SITES_PORT: "nope"/' deploy/docker-compose.yml >"$T/deploy/docker-compose.yml"
publish "$C" "$T/deploy"
refused "rolled back" "deploy edge $C"
[ "$(route relay2.mesh.example.net)" = 0 ] || fail "Caddy still has the failed commit's routes"
cmp "$EDGE/docker-compose.yml" deploy/docker-compose.yml || fail "the previous compose file is not back"
sed -i 's/^ENVIRONMENT=.*/ENVIRONMENT=elsewhere/' "$EDGE/.env"
refused "no environment named elsewhere" "deploy edge $A"
refused "unknown service" "deploy caddy $A"
refused "not a commit" "deploy edge ../../etc"
refused "unknown command" "id"
as_ci status | grep -q sites || fail "status"
[ "$(stat -c %a "$EDGE/compose.log")" = 600 ] || fail "compose.log can be read by others"
grep -q 'in_stack edge up' "$EDGE/compose.log" || fail "compose.log does not say what ran"
ok "a broken Caddyfile is refused, a failing commit is rolled back, nothing else is accepted"
echo "SMOKE OK"

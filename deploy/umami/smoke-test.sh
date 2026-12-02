#!/usr/bin/env sh
# The stats stack on this machine, as the server runs it: Umami answers its tracker script and
# its heartbeat, and the backup service writes a dump PostgreSQL can read back. Then everything
# it made is removed.
#
#   deploy/umami/smoke-test.sh          # needs Docker; pulls the pinned images
#
# The overlay (compose.test.yml) publishes Umami on 127.0.0.1 only and gives the database a
# throwaway volume, so it can run beside a real deployment without touching it.
set -eu
cd "$(dirname "$0")"

export COMPOSE_PROJECT_NAME=httpeers-stats-smoke
export UMAMI_DB_VOLUME=httpeers_umami_db_smoke
export UMAMI_BACKUP_DIR="$(mktemp -d)"
export UMAMI_DB_PASSWORD="$(openssl rand -hex 16)"
export UMAMI_APP_SECRET="$(openssl rand -hex 32)"
PORT="${SMOKE_PORT:-3901}"
export SMOKE_PORT="$PORT"
export UMAMI_EDGE_NETWORK=httpeers_edge_smoke
compose() { docker compose --env-file /dev/null -f compose.yml -f compose.test.yml "$@"; }

cleanup() {
  docker rm -f httpeers-stats-smoke-caddy >/dev/null 2>&1 || true
  compose down --remove-orphans >/dev/null 2>&1 || true
  docker volume rm "$UMAMI_DB_VOLUME" >/dev/null 2>&1 || true
  docker network rm httpeers_edge_smoke >/dev/null 2>&1 || true
  rm -rf "$UMAMI_BACKUP_DIR"
}
trap cleanup EXIT

fail() { echo "SMOKE FAILED: $*" >&2; compose logs --tail 40 >&2 || true; exit 1; }

docker volume create "$UMAMI_DB_VOLUME" >/dev/null
docker network create httpeers_edge_smoke >/dev/null 2>&1 || true
compose up -d

echo "waiting for Umami's heartbeat on 127.0.0.1:$PORT"
i=0
until curl -fsS "http://127.0.0.1:$PORT/api/heartbeat" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -lt 120 ] || fail "no heartbeat after 4 minutes"
  sleep 2
done

type=$(curl -fsS -o /dev/null -w '%{content_type}' "http://127.0.0.1:$PORT/script.js") ||
  fail "/script.js does not answer"
case "$type" in
  *javascript*) echo "ok: /script.js answers ($type)" ;;
  *) fail "/script.js answers $type, not JavaScript" ;;
esac

# The route as deploy/Caddyfile writes it, served over plain HTTP by a stock Caddy on the same
# external network: Caddy, in another compose project, reaches Umami by its service name.
caddyfile="$UMAMI_BACKUP_DIR/Caddyfile"
awk '/^stats\.statewalker\.com \{/ { on = 1 } on { print } on && /^\}/ { exit }' ../Caddyfile |
  sed '1s/^/http:\/\//' >"$caddyfile"
grep -q reverse_proxy "$caddyfile" || fail "no stats.statewalker.com block in deploy/Caddyfile"
docker run -d --rm --name httpeers-stats-smoke-caddy --network httpeers_edge_smoke \
  -p "127.0.0.1:$((PORT + 1)):80" -v "$caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2.11-alpine >/dev/null || fail "Caddy did not start"
i=0
until curl -fsS -H 'Host: stats.statewalker.com' "http://127.0.0.1:$((PORT + 1))/script.js" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -lt 30 ] || fail "Caddy's stats.statewalker.com route does not reach Umami"
  sleep 1
done
echo "ok: Caddy's stats.statewalker.com block serves /script.js"

compose exec -T umami-backup /backup.sh once || fail "the backup did not run"
dump=$(ls "$UMAMI_BACKUP_DIR"/umami-*.dump 2>/dev/null | tail -n 1)
[ -n "$dump" ] || fail "no dump in the backup directory"
compose exec -T umami-db pg_restore --list "/backups/$(basename "$dump")" | grep -q 'TABLE public website' ||
  fail "the dump holds no website table"
echo "ok: $(basename "$dump") holds the schema"

echo "memory in use (the server needs this much spare):"
docker stats --no-stream --format '  {{.Name}}: {{.MemUsage}}' \
  "$COMPOSE_PROJECT_NAME-umami-1" "$COMPOSE_PROJECT_NAME-umami-db-1" "$COMPOSE_PROJECT_NAME-umami-backup-1" 2>/dev/null ||
  docker stats --no-stream --format '  {{.Name}}: {{.MemUsage}}'
echo "SMOKE OK"

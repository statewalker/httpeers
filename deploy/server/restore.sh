#!/bin/sh
# Brings a whole deployment back from its backup onto a server prepared by bootstrap.sh: the
# identities, the stacks, then the data. One command, run on the server as the deploy user or root.
#
#   ./restore.sh --from <backup.env> --commit <sha> [options]
#
#   --from <file>      where the backup is and how to open it: the RESTIC_*, AWS_* and BACKUP_HOST
#                      lines of the OLD server's backup .env
#   --commit <sha>     the commit of main whose stacks to run (`deploy edge|umami|backup <sha>`)
#   --llm-commit <sha> the LLM appliance too, at that commit. Without it, its data is not restored
#   --rename <a=b>     sites of the domain a take the domain b (repeatable; deploy/backup/restore.sh)
#   --path <folder>    --llm-path <folder>   as given to bootstrap.sh
#   --force            replace what this server already holds
#
# The settings are not restored: each stack's .env must be there first, with this server's names.
# Its passwords may be new ones, except LITELLM_SALT_KEY, which opens the keys LiteLLM stored.
# The old relay and hub must be stopped: two with one identity must not both be online.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
EDGE=/opt/httpeers LLM=/opt/httpeers-llm
FROM="" SHA="" LLM_SHA="" FORCE="" RENAMES=""

say() { printf '%s\n' "── $*"; }
die() { printf '%s\n' "RESTORE FAILED: $*" >&2; exit 1; }
usage() { sed -n '2,20p' "$0"; exit 2; }

while [ $# -gt 0 ]; do
  case "$1" in
  --from) FROM=${2:?}; shift 2 ;;
  --commit) SHA=${2:?}; shift 2 ;;
  --llm-commit) LLM_SHA=${2:?}; shift 2 ;;
  --rename) RENAMES="$RENAMES --rename ${2:?}"; shift 2 ;;
  --path) EDGE=${2:?}; shift 2 ;;
  --llm-path) LLM=${2:?}; shift 2 ;;
  --force) FORCE=--force; shift ;;
  *) usage ;;
  esac
done
if [ ! -r "$FROM" ] || [ -z "$SHA" ]; then usage; fi
FROM=$(cd "$(dirname "$FROM")" && pwd)/$(basename "$FROM")
for stack in "$EDGE" "$EDGE/umami" "$EDGE/backup" ${LLM_SHA:+"$LLM"}; do
  [ -r "$stack/.env" ] || die "$stack/.env is missing or not readable: bootstrap.sh --settings"
done

# deploy/backup's own `restore`, with the old server's repository and this server's folders. Its
# networks are the stacks' once they exist, and temporary ones before. The settings are given to
# this command alone: exported, they would reach the backup stack that deploy.sh starts.
network() { # <the stack's> <temporary>
  if docker network inspect "$1" >/dev/null 2>&1; then echo "$1"; else
    docker network inspect "$2" >/dev/null 2>&1 || docker network create "$2" >/dev/null
    echo "$2"
  fi
}
in_backup() { # <compose arguments...>
  BACKUP_PROJECT=httpeers-restore BACKUP_ENV_FILE="$FROM" \
    BACKUP_EDGE_DIR="$EDGE" BACKUP_UMAMI_DIR="$EDGE/umami" BACKUP_LLM_DIR="$LLM" \
    BACKUP_EDGE_NETWORK=${edge_network:-} BACKUP_UMAMI_NETWORK=${umami_network:-} BACKUP_LLM_NETWORK=${llm_network:-} \
    docker compose --env-file "$FROM" -f "$HERE/../backup/compose.yml" "$@"
}
restore() {
  edge_network=$(network httpeers_edge httpeers-restore-edge)
  umami_network=$(network httpeers-stats_db httpeers-restore-umami)
  llm_network=$(network httpeers-llm_appliance httpeers-restore-llm)
  in_backup --progress quiet run --rm -T restore "$@"
}
STOPPED=""
cleanup() {
  status=$?
  if [ "$status" != 0 ]; then
    echo "RESTORE FAILED: see above. The same command with --force starts it over." >&2
    if [ -n "$STOPPED" ]; then
      echo "THE RELAY AND CADDY WERE STOPPED for it. To start them on what is there now: cd $EDGE && docker compose up -d" >&2
    fi
  fi
  in_backup --profile restore down -v >/dev/null 2>&1 || true
  docker network rm httpeers-restore-edge httpeers-restore-umami httpeers-restore-llm >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# As the folder's owner: files that root made there would stop every later deploy from CI.
deploy() { # <edge or LLM folder> <arguments of its deploy.sh...>
  root=$1
  shift
  if [ "$(id -u)" = 0 ]; then
    runuser -u "$(stat -c %U "$root")" -- env -u SSH_ORIGINAL_COMMAND "$root/bin/deploy.sh" "$@"
  else
    env -u SSH_ORIGINAL_COMMAND "$root/bin/deploy.sh" "$@"
  fi
}

# The databases fill themselves on their first start, so whether they held anything is asked now.
empty() { # <docker mount source>
  [ -z "$(docker run --rm -v "$1:/d:ro" --entrypoint find "$IMAGE" /d -mindepth 1 -maxdepth 1 | head -n 1)" ]
}
IMAGE=$(in_backup config --images backup) ||
  die "$FROM does not hold what the backup needs (RESTIC_REPOSITORY, RESTIC_PASSWORD, AWS_*)"
docker image inspect "$IMAGE" >/dev/null 2>&1 || docker pull -q "$IMAGE" >/dev/null || die "cannot pull $IMAGE"
if [ -z "$FORCE" ]; then
  empty httpeers_umami_db || die "Umami's database exists here. Nothing was changed; --force replaces it"
  empty httpeers_rustfs_data || die "the storage exists here. Nothing was changed; --force replaces the sites in it"
  [ -z "$LLM_SHA" ] || [ ! -e "$LLM/data/postgres" ] || die "LiteLLM's database exists here. Nothing was changed; --force replaces it"
fi

# Before anything is stopped or replaced: the backup opens, and every part of it is whole.
say "reading the backup"
grep -q '^BACKUP_HOST=.' "$FROM" || die "$FROM does not say BACKUP_HOST, the old server's name in the backup"
for part in relay caddy sites umami ${LLM_SHA:+llm}; do
  restore fetch "$part" /tmp/whole >/dev/null || die "the backup's part '$part' cannot be read. Nothing was changed"
done

say "the identities: the relay's key, the certificates${LLM_SHA:+, the hub}"
if [ -n "$FORCE" ] && [ -f "$EDGE/docker-compose.yml" ]; then
  STOPPED=1
  # The relay's container goes too: its log holds the identity it had, and `deploy edge` would take
  # the restored one for a loss.
  (cd "$EDGE" && docker compose stop caddy && docker compose rm -sf relay) >/dev/null 2>&1
fi
restore relay $FORCE
restore caddy $FORCE
if [ -n "$LLM_SHA" ]; then
  if [ -n "$FORCE" ] && [ -e "$LLM/current" ]; then (cd "$LLM/current" && docker compose stop hub); fi
  restore llm-hub $FORCE
fi

say "the stacks, at $SHA"
deploy "$EDGE" deploy edge "$SHA"
STOPPED=""
deploy "$EDGE" deploy umami "$SHA"
[ -z "$LLM_SHA" ] || deploy "$LLM" deploy "$LLM_SHA"

if grep -Eq '^S3_ENDPOINT=.' "$EDGE/.env" || grep -Eq '^BACKUP_SITES_ENDPOINT=.' "$FROM"; then
  # It outlived the server, and may hold sites newer than the backup, which --force would replace.
  say "the sites are in another S3 service and were left as they are. If they are gone from it too: \`restore sites\` (deploy/backup/README.md)"
else
  say "the sites"
  # shellcheck disable=SC2086
  restore sites $RENAMES $FORCE
fi

say "the statistics"
(cd "$EDGE/umami" && docker compose stop umami >/dev/null 2>&1)
restore umami --force
(cd "$EDGE/umami" && docker compose up -d --wait --wait-timeout 240 >/dev/null 2>&1) ||
  die "Umami does not start on the restored database: cd $EDGE/umami && docker compose logs umami"

if [ -n "$LLM_SHA" ]; then
  say "the LLM appliance's database"
  (cd "$LLM/current" && docker compose stop hub litellm >/dev/null 2>&1)
  restore llm-db --force
  deploy "$LLM" redeploy
fi

say "the first backup of this server"
if docker network inspect httpeers-llm_appliance >/dev/null 2>&1; then
  deploy "$EDGE" deploy backup "$SHA"
else
  say "not started: it joins the LLM appliance's network, and that is not deployed here"
fi
say "RESTORED. Left to do: the DNS (deploy/env/dns.sh), the sites' publishing keys (site-keys.mjs)"

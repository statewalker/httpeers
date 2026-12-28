#!/bin/sh
# The deploy entry point on the server: the edge stack's services, and the stacks themselves.
#
# INSTALLED BY bootstrap.sh OR BY HAND, NOT BY CI: <DEPLOY_PATH>/bin/deploy.sh (README.md). CI's key is authorised in ~/.ssh/authorized_keys ONLY as
#
#   restrict,command="<DEPLOY_PATH>/bin/deploy.sh" ssh-ed25519 AAAA... edge-deploy@httpeers
#
# so whatever command the client sends arrives here as $SSH_ORIGINAL_COMMAND, and this script is
# all that key can run. It accepts exactly:
#
#   deploy relay|sites <40-hex commit sha>   run ghcr.io/statewalker/httpeers-<service>:sha-<sha>,
#                                            verify it, go back to the previous image if it fails
#   deploy edge|umami|backup <40-hex sha>    put that commit's files of the stack in place (compose
#                                            file, Caddyfile), taken from
#                                            ghcr.io/statewalker/httpeers-deploy:sha-<sha>, start
#                                            it, verify it, go back to the previous files if it fails
#   status                                   the services and the images they run
#
# THE TRUST ANCHOR IS THE REGISTRY, as for the LLM appliance (llm-appliance/server/deploy.sh):
# the key can name a service and a commit, nothing else. What runs is what CI built from this
# repository and pushed to GHCR. A stolen key can at most redeploy an image this repository
# already built -- unlike a plain docker-group key, which is root on the host.
#
# The running image of each service is pinned in $ROOT/images.env (RELAY_IMAGE=..., SITES_IMAGE=...),
# which docker-compose.yml reads (`image: ${RELAY_IMAGE:-...:latest}`).
#
# `deploy edge` RESTARTS ONLY WHAT CHANGED: compose recreates a service whose definition differs,
# and Caddy reloads a new Caddyfile without a restart. A commit that changes the caddy or rustfs
# service does restart it, so CI never sends `edge` by itself: a person starts that workflow.
set -eu

ROOT=${EDGE_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}
REGISTRY=${EDGE_REGISTRY:-ghcr.io/statewalker} # another one only in the test
STACK_KEEP=3

say() { printf '%s\n' "$*"; }
die() {
  say "DEPLOY FAILED: $*"
  exit 1
}

if [ -n "${SSH_ORIGINAL_COMMAND:-}" ]; then
  # Split on whitespace with globbing off; every word is validated below.
  set -f
  # shellcheck disable=SC2086
  set -- $SSH_ORIGINAL_COMMAND
  set +f
fi
CMD=${1:-}

cd "$ROOT" || die "no $ROOT"
touch images.env

# The pinned image of a service ("" when it still runs :latest).
pinned() { sed -n "s/^$(var "$1")=//p" images.env | tail -1; }
var() { printf '%s_IMAGE' "$1" | tr '[:lower:]' '[:upper:]'; }
pin() {
  grep -v "^$(var "$1")=" images.env >images.env.tmp || true
  if [ -n "$2" ]; then printf '%s=%s\n' "$(var "$1")" "$2" >>images.env.tmp; fi
  mv images.env.tmp images.env
}
# Why compose failed is said in compose.log and not here: this output is public, and its messages can
# hold settings. The last few deploys' worth is kept.
quietly() { # <command...>
  (umask 077 && { tail -n 400 compose.log 2>/dev/null; echo "── $(date -u +%FT%TZ) $*"; } >compose.log.new) || return 1
  mv compose.log.new compose.log
  "$@" >>compose.log 2>&1
}
compose() { (set -a && . ./images.env && set +a && docker compose "$@"); }

relay_peer_id() { compose logs --tail=200 relay 2>&1 | grep -oE '12D3[A-Za-z0-9]{40,}' | tail -1 || true; }

# Verify a freshly started service. Status lines only, never container logs: this output lands
# in the Actions log of a PUBLIC repository.
verify() {
  case "$1" in
  relay)
    after=""
    for _ in $(seq 1 30); do
      after=$(relay_peer_id)
      [ -n "$after" ] && break
      sleep 2
    done
    [ -n "$after" ] || {
      say "the relay reported no peerId within 60s"
      return 1
    }
    # The peerId is in every multiaddr clients dial: a new one invalidates them all at once.
    if [ -n "$BEFORE" ] && [ "$BEFORE" != "$after" ]; then
      say "the relay's peerId CHANGED: $BEFORE -> $after (was the relay_key volume lost?)"
      return 1
    fi
    log=$(compose logs --tail=200 relay 2>&1 || true)
    # A relay advertising a container-internal address starts, looks healthy, and is undialable.
    printf '%s' "$log" | grep -q '/dns4/' || {
      say "the relay advertises no /dns4/ address"
      return 1
    }
    if printf '%s' "$log" | grep -qE '0\.0\.0\.0|/ip4/172\.'; then
      say "the relay advertises a container-internal address"
      return 1
    fi
    say "relay peerId: $after"
    ;;
  sites)
    code=""
    for _ in $(seq 1 30); do
      code=$(compose exec -T sites node -e '
        fetch("http://127.0.0.1:3000/", { headers: { Host: "healthcheck.invalid" } })
          .then((r) => { console.log(r.status); process.exit(0); })
          .catch(() => process.exit(1));
      ' 2>/dev/null || true)
      [ -n "$code" ] && break
      sleep 2
    done
    [ -n "$code" ] || {
      say "sites did not answer within 60s"
      return 1
    }
    say "sites answering; unknown host -> HTTP $code (404 expected)"
    ;;
  esac
}

up() {
  quietly compose up -d "$1" || {
    say "compose up $1 failed: see $ROOT/compose.log"
    compose ps -a --format 'table {{.Service}}\t{{.Status}}' || true
    return 1
  }
}

# ── The stacks' files ─────────────────────────────────────────────────────

stack_dir() { if [ "$1" = edge ]; then printf '%s' "$ROOT"; else printf '%s/%s' "$ROOT" "$1"; fi; }
stack_files() {
  case "$1" in
  edge) echo "docker-compose.yml Caddyfile" ;;
  umami) echo "compose.yml backup.sh" ;;
  backup) echo "compose.yml" ;;
  esac
}
in_stack() { # <stack> <compose arguments...>
  stack=$1
  shift
  if [ "$stack" = edge ]; then compose "$@"; else (cd "$(stack_dir "$stack")" && docker compose "$@"); fi
}

fetch_files() { # <sha>: releases/<sha> holds every stack's files of that commit
  [ -d "releases/$1" ] && return 0
  mkdir -p releases
  rm -rf "releases/$1.tmp"
  docker pull -q "$REGISTRY/httpeers-deploy:sha-$1" >/dev/null || die "cannot pull httpeers-deploy:sha-$1"
  id=$(docker create "$REGISTRY/httpeers-deploy:sha-$1") || die "cannot read httpeers-deploy:sha-$1"
  docker cp -q "$id:/deploy" "releases/$1.tmp" || { docker rm "$id" >/dev/null; die "cannot copy the files"; }
  docker rm "$id" >/dev/null
  mv "releases/$1.tmp" "releases/$1"
}

# Copied over the file, never moved: Caddy's bind mount follows the inode.
put_files() { # <stack> <from>
  for f in $(stack_files "$1"); do
    if [ -f "$2/$f" ]; then
      cat "$2/$f" >"$(stack_dir "$1")/$f" || return 1
    fi
  done
  if [ "$1" = umami ]; then chmod 755 umami/backup.sh; fi
}

save_files() { # <stack>: what runs now, for the way back
  rm -rf "previous/$1"
  mkdir -p "previous/$1"
  for f in $(stack_files "$1"); do
    if [ -f "$(stack_dir "$1")/$f" ]; then cp -p "$(stack_dir "$1")/$f" "previous/$1/$f"; fi
  done
}

# The new files are read by compose and by Caddy before they replace the live ones.
check_files() { # <stack> <sha>
  dir=$(stack_dir "$1")
  file=$(stack_files "$1")
  [ -d "releases/$2/$1" ] || { say "that commit has no files for $1"; return 1; }
  [ -r "$dir/.env" ] || { say "$dir/.env is missing or not readable"; return 1; }
  (cd "$dir" && docker compose --project-directory "$dir" --env-file "$dir/.env" \
    -f "$ROOT/releases/$2/$1/${file%% *}" config -q >/dev/null 2>&1) || {
    say "compose refuses the new $1 file with this server's .env"
    return 1
  }
  [ "$1" = edge ] || return 0
  # A commit holds a Caddyfile for every environment (deploy/env); this server's .env names one.
  name=$(sed -n 's/^ENVIRONMENT=//p' .env | tail -n 1 | tr -d "\"'")
  name=${name:-production}
  case "$name" in *[!A-Za-z0-9_-]*) say "ENVIRONMENT in .env is not a name"; return 1 ;; esac
  cp "releases/$2/environments/$name/Caddyfile" "releases/$2/edge/Caddyfile" 2>/dev/null || {
    say "that commit has no environment named $name (deploy/env)"
    return 1
  }
  # Not `config --images caddy`: it lists the services caddy depends on too, in any order.
  caddy=$(compose --project-directory "$ROOT" -f "releases/$2/edge/docker-compose.yml" config |
    awk '/^  [^ ]/ { service = $1 } service == "caddy:" && $1 == "image:" { print $2; exit }')
  [ -n "$caddy" ] || { say "the new compose file has no caddy service"; return 1; }
  # Only when it is absent: pulling `:latest` would move the tag, and `up` would then restart TLS
  # on an image this commit does not name and the way back cannot undo.
  docker image inspect "$caddy" >/dev/null 2>&1 || docker pull -q "$caddy" >/dev/null 2>&1 || true
  docker run --rm --env-file .env -v "$ROOT/releases/$2/edge/Caddyfile:/etc/caddy/Caddyfile:ro" "$caddy" \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >"releases/$2/caddy.log" 2>&1 || {
    # Not printed: it could hold a value of .env, and Actions logs are public.
    say "Caddy refuses the new Caddyfile, the running one stays: see releases/$2/caddy.log on the server"
    return 1
  }
}

reload_caddy() {
  for _ in $(seq 1 15); do
    if compose exec -T -w /etc/caddy caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  say "Caddy did not load the Caddyfile"
  return 1
}

start_stack() { # <stack>
  case "$1" in
  edge)
    quietly in_stack edge up -d --remove-orphans || { say "compose up failed: see $ROOT/compose.log"; return 1; }
    reload_caddy && verify relay && verify sites && running edge
    ;;
  umami)
    quietly in_stack umami up -d --remove-orphans --wait --wait-timeout 240 || {
      say "umami is not healthy after 4 minutes: see $ROOT/compose.log"
      return 1
    }
    # A mounted script: compose does not see that it changed, and the running shell has read it.
    if [ -f previous/umami/backup.sh ] &&
      { [ -n "${GOING_BACK:-}" ] || ! cmp -s umami/backup.sh previous/umami/backup.sh; }; then
      in_stack umami restart umami-backup >/dev/null 2>&1 || { say "umami-backup did not restart"; return 1; }
    fi
    ;;
  backup)
    # Its health is that of the last backup, so not waited for: only that it runs and stays up.
    quietly in_stack backup up -d --remove-orphans || { say "compose up failed: see $ROOT/compose.log"; return 1; }
    sleep 5
    running backup
    ;;
  esac
}

running() { # <stack>: every service of the stack is up, none is restarting
  for service in $(in_stack "$1" config --services); do
    state=$(in_stack "$1" ps -a --format '{{.State}}' "$service")
    [ "$state" = running ] || { say "$service is ${state:-absent}"; return 1; }
  done
}

deploy_stack() { # <stack> <sha>
  mkdir -p "$(stack_dir "$1")"
  fetch_files "$2"
  check_files "$1" "$2" || die "$1 $2 was not put in place"
  BEFORE=""
  if [ "$1" = edge ] && [ -f docker-compose.yml ]; then BEFORE=$(relay_peer_id); fi
  save_files "$1"
  touch "releases/$2"
  if put_files "$1" "releases/$2/$1" && start_stack "$1"; then
    printf '%s deploy %s %s ok\n' "$(date -u +%FT%TZ)" "$1" "$2" >>deploy.log
    # The newest few stay, to look at; the way back is previous/.
    # shellcheck disable=SC2012
    ls -1dt releases/* | tail -n "+$((STACK_KEEP + 1))" | xargs -r rm -rf
    say "DEPLOYED $1 $2"
    exit 0
  fi
  printf '%s deploy %s %s FAILED\n' "$(date -u +%FT%TZ)" "$1" "$2" >>deploy.log
  if [ -z "$(ls -A "previous/$1")" ]; then die "$1 $2 did not verify, and there is no previous one"; fi
  say "going back to the previous files of $1"
  GOING_BACK=1
  if put_files "$1" "previous/$1" && start_stack "$1"; then say "rolled back"; else say "ROLLBACK ALSO FAILED -- $1 needs a human"; fi
  die "$1 $2 did not verify"
}

exec 9>"$ROOT/.deploy.lock"
flock -w 600 9 || die "another deploy holds the lock"

case "$CMD" in
deploy)
  [ $# -eq 3 ] || die "usage: deploy relay|sites|edge|umami|backup <40-hex sha>"
  service=$2
  sha=$3
  printf '%s' "$sha" | grep -Eq '^[0-9a-f]{40}$' || die "not a commit sha"
  case "$service" in
  relay | sites) [ -f docker-compose.yml ] || die "$ROOT/docker-compose.yml is missing" ;;
  edge | umami | backup) deploy_stack "$service" "$sha" ;;
  *) die "unknown service: $service" ;;
  esac
  image="$REGISTRY/httpeers-$service:sha-$sha"
  previous=$(pinned "$service")
  BEFORE=""
  [ "$service" = relay ] && BEFORE=$(relay_peer_id)
  docker pull -q "$image" >/dev/null || die "cannot pull $image"
  pin "$service" "$image"
  if up "$service" && verify "$service"; then
    printf '%s deploy %s %s ok (previous %s)\n' "$(date -u +%FT%TZ)" "$service" "$sha" "${previous:-latest}" >>deploy.log
    say "DEPLOYED $service $sha"
    exit 0
  fi
  printf '%s deploy %s %s FAILED (previous %s)\n' "$(date -u +%FT%TZ)" "$service" "$sha" "${previous:-latest}" >>deploy.log
  say "rolling back $service to ${previous:-the :latest image}"
  pin "$service" "$previous"
  if up "$service" && verify "$service"; then
    say "rolled back"
  else
    say "ROLLBACK ALSO FAILED -- $service needs a human"
  fi
  die "$service $sha did not verify"
  ;;
status)
  [ $# -eq 1 ] || die "usage: status"
  compose ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'
  ;;
*)
  die "unknown command (deploy relay|sites|edge|umami|backup <sha> | status)"
  ;;
esac

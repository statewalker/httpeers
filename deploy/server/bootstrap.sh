#!/bin/sh
# Prepares a server for the stacks: run it as root, once on an empty machine, or again at any
# time. It creates what is missing and changes nothing that exists.
#
#   sudo ./bootstrap.sh --user <deploy user> [options]
#
#   --path <folder>        the edge stack (default /opt/httpeers)
#   --llm-path <folder>    the LLM appliance (default /opt/httpeers-llm)
#   --edge-key <file.pub>  CI's key for the edge, Umami and backup stacks; it can only run deploy.sh
#   --llm-key <file.pub>   CI's key for the LLM appliance
#   --settings <folder>    what `deploy/env/env.mjs write` made: edge.env, umami.env, llm.env and
#                          backup.env become each stack's .env, where there is none yet
#   --new-relay-key        make a relay identity when the volume holds none. WITHOUT IT nothing is
#                          made: a restored key keeps every client connected, a new one does not
#   --no-firewall          leave ufw alone
#
# It installs Docker (Debian and Ubuntu), opens 22, 80, 443 and 3478, creates the deploy user, the
# folders and the volumes compose must not own, and installs the deploy scripts from this checkout.
# Then: `deploy edge <sha>`, `deploy umami <sha>`, `deploy backup <sha>` (README.md).
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
EDGE=/opt/httpeers LLM=/opt/httpeers-llm
DEPLOY_USER="" EDGE_KEY="" LLM_KEY="" SETTINGS="" NEW_RELAY_KEY="" FIREWALL=1

say() { printf '%s\n' "$*"; }
die() { say "BOOTSTRAP FAILED: $*" >&2; exit 1; }
usage() { sed -n '2,23p' "$0"; exit 2; }

while [ $# -gt 0 ]; do
  case "$1" in
  --user) DEPLOY_USER=${2:?}; shift 2 ;;
  --path) EDGE=${2:?}; shift 2 ;;
  --llm-path) LLM=${2:?}; shift 2 ;;
  --edge-key) EDGE_KEY=${2:?}; shift 2 ;;
  --llm-key) LLM_KEY=${2:?}; shift 2 ;;
  --settings) SETTINGS=${2:?}; shift 2 ;;
  --new-relay-key) NEW_RELAY_KEY=1; shift ;;
  --no-firewall) FIREWALL=""; shift ;;
  *) usage ;;
  esac
done
[ "$(id -u)" = 0 ] || die "run it as root"
printf '%s' "$DEPLOY_USER" | grep -Eq '^[a-z_][a-z0-9_-]*$' || usage
for dir in "$EDGE" "$LLM"; do
  # They go into authorized_keys, inside quotes.
  printf '%s' "$dir" | grep -Eq '^/[A-Za-z0-9._/-]+$' || die "not a folder: $dir"
done
for file in "$EDGE_KEY" "$LLM_KEY"; do
  [ -z "$file" ] || { [ "$(wc -l <"$file")" -le 1 ] && ssh-keygen -l -f "$file" >/dev/null; } ||
    die "$file is not one public key"
done

if docker compose version >/dev/null 2>&1; then say "docker: present"; else
  say "docker: installing"
  apt-get update -q >/dev/null
  # Debian and Ubuntu name the compose plugin differently.
  DEBIAN_FRONTEND=noninteractive apt-get install -yq docker.io >/dev/null
  DEBIAN_FRONTEND=noninteractive apt-get install -yq docker-compose-v2 >/dev/null 2>&1 ||
    DEBIAN_FRONTEND=noninteractive apt-get install -yq docker-compose-plugin >/dev/null 2>&1 ||
    DEBIAN_FRONTEND=noninteractive apt-get install -yq docker-compose >/dev/null
  docker compose version >/dev/null 2>&1 || die "no compose plugin in this system's packages: install Docker from docs.docker.com, then run this again"
fi
docker info >/dev/null 2>&1 || systemctl enable --now docker

# What the LLM appliance's deploy script runs on the host.
for tool in curl python3; do
  command -v "$tool" >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -yq "$tool" >/dev/null
done

if [ -n "$FIREWALL" ]; then
  command -v ufw >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -yq ufw >/dev/null
  # Every port the SSH server listens on, so that enabling the firewall locks nobody out. Asked of
  # the server and of this session: sudo hides SSH_CONNECTION.
  ports=$({ sshd -T 2>/dev/null || /usr/sbin/sshd -T 2>/dev/null; } | awk '$1 == "port" { print $2 "/tcp" }')
  session=$(printf '%s' "${SSH_CONNECTION:-}" | awk 'NF { print $4 "/tcp" }')
  # shellcheck disable=SC2086
  for rule in $ports $session 22/tcp 80/tcp 443/tcp 3478/udp 3478/tcp; do ufw allow "$rule" >/dev/null; done
  ufw --force enable >/dev/null
  say "firewall: open for ssh, 80, 443, 3478"
fi

id "$DEPLOY_USER" >/dev/null 2>&1 || useradd --create-home --shell /bin/sh "$DEPLOY_USER"
usermod -aG docker "$DEPLOY_USER"
group=$(id -gn "$DEPLOY_USER")
for dir in "$EDGE" "$EDGE/bin" "$EDGE/umami" "$EDGE/backup" "$LLM" "$LLM/bin" "$LLM/data" "$LLM/releases"; do
  [ -d "$dir" ] || install -d -o "$DEPLOY_USER" -g "$group" -m 750 "$dir"
done

for volume in httpeers_relay_key httpeers_rustfs_data httpeers_umami_db; do
  docker volume inspect "$volume" >/dev/null 2>&1 || {
    docker volume create "$volume" >/dev/null
    say "volume: $volume created"
  }
done

# The edge stack's own volume, made here only so that certificates can be restored into it before
# the first start. With the labels compose gives it, or compose would warn about it.
docker volume inspect httpeers_caddy_data >/dev/null 2>&1 || docker volume create \
  --label com.docker.compose.project=httpeers --label com.docker.compose.volume=caddy_data \
  httpeers_caddy_data >/dev/null

# By rename: a running deploy keeps reading the script it started with.
put_script() { # <from> <to>
  install -o "$DEPLOY_USER" -g "$group" -m 755 "$1" "$2.new"
  mv "$2.new" "$2"
}
put_script "$HERE/deploy.sh" "$EDGE/bin/deploy.sh"
put_script "$HERE/../llm-appliance/server/deploy.sh" "$LLM/bin/deploy.sh"

authorise() { # <file.pub> <script>
  [ -n "$1" ] || return 0
  home=$(getent passwd "$DEPLOY_USER" | cut -d: -f6)
  keys=$home/.ssh/authorized_keys
  install -d -o "$DEPLOY_USER" -g "$group" -m 700 "$home/.ssh"
  [ -f "$keys" ] || install -o "$DEPLOY_USER" -g "$group" -m 600 /dev/null "$keys"
  body=$(awk '{print $2}' "$1")
  if grep -qF "$body" "$keys"; then say "key for $2: present"; return 0; fi
  # A file without a last line break would swallow the new line into the last key.
  [ -z "$(tail -c 1 "$keys")" ] || echo >>"$keys"
  printf 'restrict,command="%s" %s\n' "$2" "$(cat "$1")" >>"$keys"
  say "key for $2: added"
}
authorise "$EDGE_KEY" "$EDGE/bin/deploy.sh"
authorise "$LLM_KEY" "$LLM/bin/deploy.sh"

if [ -n "$SETTINGS" ]; then
  for pair in "edge:$EDGE" "umami:$EDGE/umami" "backup:$EDGE/backup" "llm:$LLM"; do
    from=$SETTINGS/${pair%%:*}.env to=${pair#*:}/.env
    [ -f "$from" ] || continue
    if [ -e "$to" ]; then say "settings: $to exists, left as it is"; else
      install -o "$DEPLOY_USER" -g "$group" -m 600 "$from" "$to"
      say "settings: $to written"
    fi
  done
fi

if [ -n "$NEW_RELAY_KEY" ]; then
  # Never overwrites: the relay's own command refuses when a key exists.
  docker run --rm -v httpeers_relay_key:/data -e RELAY_KEY_PATH=/data/.httpeers/relay.key \
    "${RELAY_IMAGE:-ghcr.io/statewalker/httpeers-relay:latest}" node apps/relay/dist/bootstrap.js |
    grep -E 'already exists|wrote a new' || die "the relay's key could not be made"
fi
say "READY: $EDGE and $LLM, for $DEPLOY_USER"

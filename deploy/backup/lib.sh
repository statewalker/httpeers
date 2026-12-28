# Shared by backup.sh and restore.sh. Sourced, not run.

# What is backed up, each part a restic snapshot of its own (tag = the part's name).
ALL_PARTS="sites history umami llm relay caddy config repos"
PARTS=${BACKUP_PARTS:-sites history umami llm relay caddy config${BACKUP_REPOS:+ repos}}
HOST=${BACKUP_HOST:-server}
WORK=${BACKUP_WORK:-/work}
EDGE=${BACKUP_EDGE_SRC:-/src/edge}
UMAMI=${BACKUP_UMAMI_SRC:-/src/umami}
LLM=${BACKUP_LLM_SRC:-/src/llm}
UMAMI_DB_HOST=${BACKUP_UMAMI_DB_HOST:-umami-db}
LLM_DB_HOST=${BACKUP_LLM_DB_HOST:-postgres}

export RESTIC_CACHE_DIR="$WORK/cache"

say() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
err() { say "$*" >&2; }

for part in $PARTS; do
  case " $ALL_PARTS " in
  *" $part "*) ;;
  *) err "BACKUP_PARTS: no part named '$part' (there are: $ALL_PARTS)"; exit 2 ;;
  esac
done

# A value from a stack's own .env file, so that no secret is written down a second time.
# Prints nothing when the file or the name is missing. One pair of surrounding quotes is dropped,
# as compose does.
env_value() { # <file> <NAME>
  [ -r "$1" ] || return 0
  sed -n "s/^$2=//p" "$1" | tail -n 1 | tr -d '\r' |
    sed -e "s/^\"\(.*\)\"\$/\1/" -e "s/^'\(.*\)'\$/\1/"
}

need() { # <what it is> <value>
  [ -n "$2" ] || { err "missing: $1"; return 1; }
}

# rclone's remote `live:`, the storage the sites are served from: the edge stack's own address, key
# and bucket, unless BACKUP_SITES_* name others.
live_remote() {
  live_endpoint=${BACKUP_SITES_ENDPOINT:-$(env_value "$EDGE/.env" S3_ENDPOINT)}
  live_region=${BACKUP_SITES_REGION:-$(env_value "$EDGE/.env" S3_REGION)}
  SITES_BUCKET=${BACKUP_SITES_BUCKET:-$(env_value "$EDGE/.env" S3_BUCKET)}
  SITES_BUCKET=${SITES_BUCKET:-sites}
  export RCLONE_CONFIG_LIVE_TYPE=s3
  export RCLONE_CONFIG_LIVE_PROVIDER="${BACKUP_SITES_PROVIDER:-Other}"
  export RCLONE_CONFIG_LIVE_ENDPOINT="${live_endpoint:-http://rustfs:9000}"
  export RCLONE_CONFIG_LIVE_REGION="${live_region:-us-east-1}"
  export RCLONE_CONFIG_LIVE_FORCE_PATH_STYLE=true
  RCLONE_CONFIG_LIVE_ACCESS_KEY_ID=${BACKUP_SITES_ACCESS_KEY_ID:-$(env_value "$EDGE/.env" S3_ACCESS_KEY_ID)}
  RCLONE_CONFIG_LIVE_SECRET_ACCESS_KEY=${BACKUP_SITES_SECRET_ACCESS_KEY:-$(env_value "$EDGE/.env" S3_SECRET_ACCESS_KEY)}
  export RCLONE_CONFIG_LIVE_ACCESS_KEY_ID RCLONE_CONFIG_LIVE_SECRET_ACCESS_KEY
  need "the sites storage's key (S3_ACCESS_KEY_ID in the edge .env)" "$RCLONE_CONFIG_LIVE_ACCESS_KEY_ID" &&
    need "the sites storage's secret (S3_SECRET_ACCESS_KEY in the edge .env)" "$RCLONE_CONFIG_LIVE_SECRET_ACCESS_KEY"
}

# Is a dump whole, and does it hold the table that makes it worth restoring?
dump_holds() { # <file> <table>
  pg_restore --list "$1" >"$1.toc" 2>/dev/null || { rm -f "$1.toc"; err "$1 is not a readable dump"; return 1; }
  if grep -q "TABLE DATA public \"\{0,1\}$2\"\{0,1\} " "$1.toc"; then rm -f "$1.toc"; return 0; fi
  rm -f "$1.toc"
  err "$1 holds no table '$2'"
  return 1
}

# Does a restored part hold what a restore needs? The same check runs on a fresh copy before it
# is stored and on the copy that came back from the repository.
part_is_whole() { # <part> <dir>
  case "$1" in
  sites) [ -n "$(find "$2/bucket" -type f 2>/dev/null | head -n 1)" ] || { err "sites: no file"; return 1; } ;;
  history) [ -n "$(find "$2" -name '*.bundle' 2>/dev/null | head -n 1)" ] || { err "history: no bundle"; return 1; } ;;
  repos) [ -n "$(find "$2" -name '*.pack' 2>/dev/null | head -n 1)" ] || { err "repos: no repository"; return 1; } ;;
  umami) dump_holds "$2/umami.dump" website ;;
  llm) dump_holds "$2/litellm.dump" LiteLLM_VerificationToken && need "the hub's key" "$(find "$2/hub" -name hub.key -size +0c 2>/dev/null)" ;;
  relay) need "the relay's key" "$(find "$2/key" -name relay.key -size +0c 2>/dev/null | head -n 1)" ;;
  caddy) need "Caddy's data" "$(find "$2/data" -type f 2>/dev/null | head -n 1)" ;;
  config) need "the edge stack's .env" "$(find "$2/edge" -name .env -size +0c 2>/dev/null)" ;;
  esac
}

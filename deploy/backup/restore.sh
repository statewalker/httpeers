#!/bin/sh
# Brings a backup back, onto this server or onto a new one.
#
#   restore fetch <part>|all <dir>   the files of the newest snapshot, into <dir>; changes nothing else
#   restore sites                    into the storage BACKUP_SITES_ENDPOINT names (any S3 service)
#   restore site <host> <version> [<dir>]   one site as it was (`backup history <host>` lists its
#                                    versions), into that storage or, with <dir>, into a folder
#   restore copy-sites               the sites as they are now, no backup involved, from their storage
#                                    into the one BACKUP_COPY_* name; every file is compared
#   restore umami | llm-db           into that stack's running database, replacing what it holds
#   restore relay | caddy | llm-hub  into that volume or folder, which must be empty
#
#   --snapshot <id>   another snapshot than the newest (see `backup list`)
#   --rename <a=b>    sites only, repeatable: the folder of a site named a, or under a, takes the name
#                     b instead (example.org=example.net); the longest a wins. Pages keep the
#                     addresses written inside them until the site is published again
#   --force           write where something already is
#
# NOTHING IS OVERWRITTEN WITHOUT --force: a storage that holds sites, a database that holds
# tables, a key that exists. The relay's key above all: every client pins it.
# The settings (part `config`) are only ever fetched: on a new environment they are read, not
# copied, because addresses and names differ there.
set -eu
set -o pipefail
. "$(dirname "$(readlink -f "$0")")/lib.sh"
. "$(dirname "$(readlink -f "$0")")/history.sh"
STAGE=$WORK/stage
umask 077

SNAPSHOT=latest FORCE="" ARGS="" RENAMES=""
while [ $# -gt 0 ]; do
  case "$1" in
  --snapshot) SNAPSHOT=${2:?--snapshot needs an id}; shift 2 ;;
  --rename)
    printf '%s' "${2:-}" | grep -Eq '^[a-z0-9.-]+=[a-z0-9.-]+$' || { err "--rename needs old.name=new.name"; exit 2; }
    RENAMES="$RENAMES $2"
    shift 2
    ;;
  --force) FORCE=1; shift ;;
  -*) err "unknown option $1"; exit 2 ;;
  *) ARGS="$ARGS $1"; shift ;;
  esac
done
# shellcheck disable=SC2086
set -- $ARGS

# Each step returns its own failure, so that it stops the restore however `fetch` is called: the
# shell drops `set -e` inside a function called before `&&` or in an `if`.
fetch() { # <part> <dir>
  mkdir -p "$2" || return 1
  if [ "$SNAPSHOT" = latest ]; then
    restic restore --quiet --host "$HOST" --tag "$1" --target "$2" "latest:$STAGE/$1" || return 1
  else
    restic restore --quiet --target "$2" "$SNAPSHOT:$STAGE/$1" || return 1
  fi
  part_is_whole "$1" "$2"
}

rename_sites() { # <folder with one folder per site>
  for from in "$1"/*/; do
    from=$(basename "$from")
    best="" to=""
    for pair in $RENAMES; do
      old=${pair%%=*}
      case "$from" in
      "$old") [ ${#old} -le ${#best} ] || { best=$old; to=${pair#*=}; } ;;
      *".$old") [ ${#old} -le ${#best} ] || { best=$old; to=${from%"$old"}${pair#*=}; } ;;
      esac
    done
    if [ -z "$to" ] || [ "$to" = "$from" ]; then continue; fi
    [ ! -e "$1/$to" ] || { err "$from would take the name of another site, $to"; return 1; }
    mv "$1/$from" "$1/$to"
    say "site $from is now $to"
  done
}

refuse() { err "REFUSED: $1. Use --force to replace it."; exit 1; }

into_folder() { # <part> <folder inside the snapshot> <target>
  if [ -n "$(find "$3" -mindepth 1 2>/dev/null | head -n 1)" ]; then
    [ -n "$FORCE" ] || refuse "$3 is not empty"
    find "$3" -mindepth 1 -delete
  fi
  mkdir -p "$3"
  cp -a "$TMP/$2/." "$3/"
}

into_database() { # <dump> <host> <user> <database>
  tables=$(psql -h "$2" -U "$3" -d "$4" -Atc \
    "select count(*) from information_schema.tables where table_schema = 'public'")
  [ "$tables" = 0 ] || [ -n "$FORCE" ] || refuse "the database $4 already holds $tables tables"
  # The whole schema goes first: --clean alone leaves tables a newer version added.
  psql -q -v ON_ERROR_STOP=1 -h "$2" -U "$3" -d "$4" \
    -c 'set client_min_messages = warning; drop schema public cascade; create schema public'
  pg_restore --exit-on-error --no-owner --no-privileges -h "$2" -U "$3" -d "$4" "$1"
}

part=${1:-}
if [ "$part" = fetch ]; then
  [ $# -eq 3 ] || { err "restore fetch <part>|all <dir>"; exit 2; }
  parts=$2
  if [ "$2" = all ]; then parts=$PARTS; fi
  missing=""
  for p in $parts; do
    if fetch "$p" "$3/$p"; then say "fetched $p into $3/$p"; else missing="$missing $p"; fi
  done
  [ -z "$missing" ] || { err "NOT FETCHED:$missing"; exit 1; }
  exit 0
fi

TMP=$WORK/restore
rm -rf "$TMP"
trap 'rm -rf "$TMP"' EXIT
case "$part" in
sites)
  live_remote
  if [ -z "$FORCE" ] && [ -n "$(rclone lsf "live:$SITES_BUCKET" --max-depth 1 2>/dev/null | head -n 1)" ]; then
    refuse "the bucket $SITES_BUCKET already holds sites"
  fi
  fetch sites "$TMP"
  rename_sites "$TMP/bucket"
  rclone mkdir "live:$SITES_BUCKET"
  # Every file is written and read back: an object uploaded in pieces has no MD5, so comparing
  # hashes would pass over one that differs and has the same size.
  rclone sync "$TMP/bucket" "live:$SITES_BUCKET" --ignore-times --log-level NOTICE
  rclone check "$TMP/bucket" "live:$SITES_BUCKET" --download --log-level NOTICE
  ;;
copy-sites)
  live_remote
  need "BACKUP_COPY_ENDPOINT" "${BACKUP_COPY_ENDPOINT:-}"
  need "BACKUP_COPY_ACCESS_KEY_ID" "${BACKUP_COPY_ACCESS_KEY_ID:-}"
  need "BACKUP_COPY_SECRET_ACCESS_KEY" "${BACKUP_COPY_SECRET_ACCESS_KEY:-}"
  export RCLONE_CONFIG_COPY_TYPE=s3 RCLONE_CONFIG_COPY_FORCE_PATH_STYLE=true
  export RCLONE_CONFIG_COPY_PROVIDER="${BACKUP_COPY_PROVIDER:-Other}"
  export RCLONE_CONFIG_COPY_ENDPOINT="$BACKUP_COPY_ENDPOINT"
  export RCLONE_CONFIG_COPY_REGION="${BACKUP_COPY_REGION:-us-east-1}"
  export RCLONE_CONFIG_COPY_ACCESS_KEY_ID="$BACKUP_COPY_ACCESS_KEY_ID"
  export RCLONE_CONFIG_COPY_SECRET_ACCESS_KEY="$BACKUP_COPY_SECRET_ACCESS_KEY"
  to=${BACKUP_COPY_BUCKET:-$SITES_BUCKET}
  if [ "${BACKUP_COPY_ENDPOINT%/}/$to" = "${RCLONE_CONFIG_LIVE_ENDPOINT%/}/$SITES_BUCKET" ]; then
    err "both are $BACKUP_COPY_ENDPOINT, bucket $to"
    exit 2
  fi
  # An empty source would empty the target.
  # Not into `head`: it would end rclone early, and pipefail the restore, when there are many sites.
  held=$(rclone lsf "live:$SITES_BUCKET" --max-depth 1)
  need "a site in the bucket $SITES_BUCKET" "$held"
  if [ -z "$FORCE" ] && [ -n "$(rclone lsf "copy:$to" --max-depth 1 2>/dev/null | head -n 1)" ]; then
    refuse "the bucket $to already holds sites"
  fi
  rclone mkdir "copy:$to"
  rclone sync "live:$SITES_BUCKET" "copy:$to" --ignore-times --log-level NOTICE
  rclone check "live:$SITES_BUCKET" "copy:$to" --download --log-level NOTICE
  ;;
site)
  site=${2:-} version=${3:-} into=${4:-}
  if skipped "$site" || ! printf '%s' "$version" | grep -Eq '^[0-9a-f]{4,64}$'; then
    err "restore site <host> <version> [<dir>]"
    exit 2
  fi
  if [ -z "$into" ]; then
    live_remote
    if [ -z "$FORCE" ] && [ -n "$(rclone lsf "live:$SITES_BUCKET/$site" --max-depth 1 2>/dev/null | head -n 1)" ]; then
      refuse "$site is published now"
    fi
  elif [ -n "$(find "$into" -mindepth 1 2>/dev/null | head -n 1)" ] && [ -z "$FORCE" ]; then
    refuse "$into is not empty"
  fi
  if [ "$SNAPSHOT" = latest ]; then
    restic restore --quiet --host "$HOST" --tag history --target "$TMP/bundles" "latest:$STAGE/history/$site"
  else
    restic restore --quiet --target "$TMP/bundles" "$SNAPSHOT:$STAGE/history/$site"
  fi
  rebuild_repository "$TMP/bundles" "$TMP/site.git"
  mkdir -p "$TMP/files"
  site_files "$TMP/site.git" "$TMP/files" checkout --quiet "$version" -- . ||
    { err "no version $version of $site"; exit 1; }
  if [ -n "$into" ]; then
    mkdir -p "$into"
    rclone sync "$TMP/files" "$into" --ignore-times --log-level NOTICE
  else
    rclone sync "$TMP/files" "live:$SITES_BUCKET/$site" --ignore-times --log-level NOTICE
    rclone check "$TMP/files" "live:$SITES_BUCKET/$site" --download --log-level NOTICE
  fi
  part="$site at $version"
  ;;
umami)
  PGPASSWORD=${BACKUP_UMAMI_DB_PASSWORD:-$(env_value "$UMAMI/.env" UMAMI_DB_PASSWORD)}
  export PGPASSWORD
  fetch umami "$TMP"
  into_database "$TMP/umami.dump" "$UMAMI_DB_HOST" "${BACKUP_UMAMI_DB_USER:-umami}" "${BACKUP_UMAMI_DB_NAME:-umami}"
  ;;
llm-db)
  PGPASSWORD=${BACKUP_LLM_DB_PASSWORD:-$(env_value "$LLM/.env" POSTGRES_PASSWORD)}
  export PGPASSWORD
  fetch llm "$TMP"
  into_database "$TMP/litellm.dump" "$LLM_DB_HOST" "${BACKUP_LLM_DB_USER:-litellm}" "${BACKUP_LLM_DB_NAME:-litellm}"
  ;;
llm-hub)
  fetch llm "$TMP"
  into_folder llm hub "$LLM/data/hub"
  ;;
relay)
  fetch relay "$TMP"
  into_folder relay key /src/relay
  ;;
caddy)
  fetch caddy "$TMP"
  into_folder caddy data /src/caddy
  ;;
*) sed -n '2,25p' "$0"; exit 2 ;;
esac
say "RESTORED: $part"

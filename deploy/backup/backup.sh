#!/bin/sh
# Backs up everything of this deployment that git cannot rebuild, encrypted, off the machine.
#
#   backup daemon    once a day, for ever; the container's normal command
#   backup once      now; exits 1 if any part failed
#   backup verify    brings the newest snapshot of every part back and checks it
#   backup healthy   exits 0 while the last complete backup is recent: the container's health
#   backup list      the snapshots
#   backup history [<site>]   the sites whose versions are kept, or one site's versions
#
# EVERY PART IS ITS OWN SNAPSHOT, and a part that fails is not stored and does not stop the
# others: a database that is down must not cost a day of the sites' backup, and an empty copy
# must never become "the newest backup". The run as a whole then counts as failed.
set -eu
set -o pipefail
. "$(dirname "$(readlink -f "$0")")/lib.sh"
. "$(dirname "$(readlink -f "$0")")/history.sh"
. "$(dirname "$(readlink -f "$0")")/repos.sh"

INTERVAL=${BACKUP_INTERVAL_SECONDS:-86400}
RETRY=${BACKUP_RETRY_SECONDS:-3600}
VERIFY_EVERY=${BACKUP_VERIFY_SECONDS:-604800}
STATE=$WORK/state
STAGE=$WORK/stage
umask 077
mkdir -p "$STATE" "$STAGE" "$RESTIC_CACHE_DIR"

now() { date +%s; }
since() { # seconds since the event a state file records; a very long time if it never happened
  last=$(cat "$STATE/$1" 2>/dev/null || echo 0)
  echo $(($(now) - last))
}

# Dead man's switch, optional: the address is called after every run, with /fail appended when it
# failed (healthchecks.io's convention). It is what notices a machine that is gone.
ping() { # "" | /fail
  [ -n "${BACKUP_PING_URL:-}" ] || return 0
  wget -q -T 10 -O /dev/null "$BACKUP_PING_URL$1" || err "the ping to BACKUP_PING_URL failed"
}

repository_ready() {
  restic cat config >/dev/null 2>&1 && return 0
  # `init` refuses to overwrite a repository, so a wrong password or an unreachable service ends
  # here as an error and never as a second, empty repository.
  say "no repository found; creating it"
  restic init
}

# ── The parts: each fills the directory $1 ────────────────────────────────

copy_sites() {
  live_remote || return 1
  # Kept between runs, so a day's copy moves only what changed.
  # Compared by size and the storage's own time: an object uploaded in pieces has no MD5, and
  # --checksum would then miss a change that keeps the size.
  mkdir -p "$1/bucket"
  rclone sync "live:$SITES_BUCKET" "$1/bucket" --use-server-modtime --stats-one-line --log-level NOTICE
}

copy_history() {
  # From a half-copied bucket it would record sites that were never published so.
  [ -n "$SITES_COPIED" ] || { err "history: the sites were not copied in this run"; return 1; }
  # The bundles are kept between runs. When they are lost, the ones already stored come first: a
  # history begun anew would otherwise take their place in the newest snapshot.
  if [ -z "$(ls -A "$1")" ]; then
    stored=$(restic snapshots --host "$HOST" --tag history --latest 1 --json) || return 1
    case "$stored" in
    *'"tree"'*)
      # Beside its place, and moved there whole: a run after an interrupted restore would take the
      # half that arrived for all there is, and its shorter history would replace the stored one.
      rm -rf "$WORK/history-restore"
      restic restore --quiet --host "$HOST" --tag history --target "$WORK/history-restore" "latest:$STAGE/history" || return 1
      rmdir "$1" && mv "$WORK/history-restore" "$1" || return 1
      ;;
    esac
  fi
  record_history "$STAGE/sites/bucket" "$1"
}

copy_umami() {
  PGPASSWORD=${BACKUP_UMAMI_DB_PASSWORD:-$(env_value "$UMAMI/.env" UMAMI_DB_PASSWORD)}
  export PGPASSWORD
  need "Umami's database password (UMAMI_DB_PASSWORD in its .env)" "$PGPASSWORD" || return 1
  # No --compress: restic compresses and deduplicates, which a compressed dump defeats.
  pg_dump --format=custom --compress=0 -h "$UMAMI_DB_HOST" -U "${BACKUP_UMAMI_DB_USER:-umami}" \
    -d "${BACKUP_UMAMI_DB_NAME:-umami}" --file="$1/umami.dump"
}

copy_llm() {
  PGPASSWORD=${BACKUP_LLM_DB_PASSWORD:-$(env_value "$LLM/.env" POSTGRES_PASSWORD)}
  export PGPASSWORD
  need "the LLM appliance's database password (POSTGRES_PASSWORD in its .env)" "$PGPASSWORD" || return 1
  pg_dump --format=custom --compress=0 -h "$LLM_DB_HOST" -U "${BACKUP_LLM_DB_USER:-litellm}" \
    -d "${BACKUP_LLM_DB_NAME:-litellm}" --file="$1/litellm.dump" || return 1
  cp -a "$LLM/data/hub" "$1/hub"
}

copy_relay() { cp -a /src/relay "$1/key"; }
copy_caddy() { cp -a /src/caddy "$1/data"; }

# Settings, secrets included: with them a new machine is this one again. Only named files, so that
# data beside them is not taken by accident.
copy_config() {
  for stack in "edge:$EDGE" "umami:$UMAMI" "llm:$LLM"; do
    local name=${stack%%:*} dir=${stack#*:}
    [ -d "$dir" ] || continue
    mkdir -p "$1/$name"
    for file in .env images.env docker-compose.yml compose.yml Caddyfile; do
      if [ -f "$dir/$file" ]; then cp -p "$dir/$file" "$1/$name/$file" || return 1; fi
    done
  done
  # Which release of the LLM appliance ran: its files come from the image of that commit.
  if [ -L "$LLM/current" ]; then readlink "$LLM/current" >"$1/llm/current"; fi
}

# Kept between runs, so that the next one moves only what changed.
kept() { case "$1" in sites | history | repos) ;; *) return 1 ;; esac; }

store() { # <part>
  local dir="$STAGE/$1"
  kept "$1" || rm -rf "$dir"
  mkdir -p "$dir"
  "copy_$1" "$dir" || return 1
  part_is_whole "$1" "$dir" || return 1
  restic backup --quiet --host "$HOST" --tag "$1" "$dir" || return 1
  if { [ "$1" = history ] || [ "$1" = repos ]; } && [ -s "$WORK/$1-failed" ]; then
    err "$1: stored, except the newest version of: $(tr '\n' ' ' <"$WORK/$1-failed")"
    return 1
  fi
  # Copies that hold secrets are not left behind. The kept ones have none of the server's own.
  kept "$1" || rm -rf "$dir"
}

# One backup or check at a time: a person's `backup once` and the daily run share the same folders.
# The lock goes with the process that holds it.
alone() {
  exec 9>"$WORK/lock"
  flock -n 9 || { err "another backup or check is running"; exit 3; }
}

once() {
  alone
  say "backup of: $PARTS"
  failed=""
  if ! repository_ready; then
    err "BACKUP FAILED: the repository cannot be opened or created"
    ping /fail
    return 1
  fi
  restic unlock --quiet || true # stale locks only: those of a run that was killed
  SITES_COPIED=""
  for part in $PARTS; do
    if [ "$part" = repos ] && [ "$(since repos)" -lt "$REPOS_EVERY" ]; then continue; fi
    # In a child, so that no failure and no variable of one part reaches the next.
    if (store "$part"); then
      say "ok: $part"
      if [ "$part" = sites ]; then SITES_COPIED=1; fi
      if [ "$part" = repos ]; then now >"$STATE/repos"; fi
    else
      failed="$failed $part"
      kept "$part" || rm -rf "${STAGE:?}/$part"
      err "FAILED: $part"
    fi
  done
  # Old snapshots go only after a complete run: a part that has been failing for weeks must not
  # have its last good copies aged out meanwhile.
  if [ -z "$failed" ]; then
    restic forget --quiet --host "$HOST" --group-by host,tags --prune \
      --keep-daily "${BACKUP_KEEP_DAILY:-14}" --keep-weekly "${BACKUP_KEEP_WEEKLY:-8}" \
      --keep-monthly "${BACKUP_KEEP_MONTHLY:-12}" || failed=" retention"
  fi
  if [ -n "$failed" ]; then
    err "BACKUP FAILED:$failed"
    ping /fail
    return 1
  fi
  now >"$STATE/backup"
  say "BACKUP OK"
  ping ""
}

verify() {
  alone
  say "bringing the newest snapshots back"
  out=$WORK/verify
  rm -rf "$out"
  bad=""
  restic check --quiet --read-data-subset="${BACKUP_CHECK_SUBSET:-10%}" || bad=" repository"
  for part in $PARTS; do
    if restic restore --quiet --host "$HOST" --tag "$part" --target "$out/$part" "latest:$STAGE/$part" &&
      part_is_whole "$part" "$out/$part" &&
      { [ "$part" != history ] || history_opens "$out/$part"; } &&
      { [ "$part" != repos ] || repos_open "$out/$part"; }; then say "restored: $part"; else bad="$bad $part"; fi
    rm -rf "${out:?}/$part"
  done
  if [ -n "$bad" ]; then
    err "VERIFY FAILED:$bad"
    rm -f "$STATE/verify"
    ping /fail
    return 1
  fi
  now >"$STATE/verify"
  say "VERIFY OK"
}

daemon() {
  say "daily backup of '$HOST' ($PARTS)"
  while :; do
    pause=$RETRY
    if [ "$(since backup)" -ge "$INTERVAL" ]; then
      if ! (once); then sleep "$RETRY" & wait $!; continue; fi
    fi
    if [ "$(since verify)" -ge "$VERIFY_EVERY" ]; then (verify) || true; fi
    left=$((INTERVAL - $(since backup)))
    [ "$left" -ge "$pause" ] || pause=$left
    [ "$pause" -ge 1 ] || pause=1
    sleep "$pause" &
    wait $!
  done
}

versions() { # [<site>]
  if [ -z "${1:-}" ]; then ls "$STAGE/history"; return; fi
  if skipped "$1" || [ ! -d "$WORK/history/$1.git" ]; then err "no history of '$1'"; return 1; fi
  site_git "$WORK/history/$1.git" log --date=format:'%Y-%m-%d %H:%M' --format='%h  %cd' --shortstat "$HISTORY_BRANCH" --
}

# A missed day turns the container unhealthy, and so does a backup that could not be restored.
healthy() {
  [ "$(since backup)" -le $((INTERVAL + 2 * RETRY)) ] || { echo "no complete backup for $(since backup) s"; return 1; }
  [ "$(since verify)" -le $((VERIFY_EVERY + 2 * INTERVAL)) ] || { echo "no successful restore check for $(since verify) s"; return 1; }
}

trap 'exit 143' TERM INT
case "${1:-daemon}" in
daemon) daemon ;;
once) (once) ;;
verify) (verify) ;;
healthy) healthy ;;
list) restic snapshots --host "$HOST" ;;
history) versions "${2:-}" ;;
*) sed -n '2,10p' "$0"; exit 2 ;;
esac

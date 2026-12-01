#!/bin/sh
# Dumps the Umami database into /backups (custom format, for pg_restore), then removes dumps older
# than BACKUP_KEEP_DAYS. As the umami-backup service's entrypoint it dumps at start and then every
# BACKUP_INTERVAL_SECONDS; `backup.sh once` dumps once and exits.
#
# A dump is written under a temporary name and renamed when pg_dump succeeded, so a file named
# umami-*.dump is always complete: a failed run leaves no file that looks like a backup.
set -eu

dump() {
  name="umami-$(date -u +%Y%m%dT%H%M%SZ).dump"
  if pg_dump --format=custom --file="/backups/.$name.tmp"; then
    mv "/backups/.$name.tmp" "/backups/$name"
    echo "backup: wrote $name"
  else
    rm -f "/backups/.$name.tmp"
    echo "backup: pg_dump FAILED" >&2
    return 1
  fi
  find /backups -maxdepth 1 -name 'umami-*.dump' -mtime +"${BACKUP_KEEP_DAYS:-14}" -print -delete |
    sed 's/^/backup: removed /'
}

if [ "${1:-}" = once ]; then
  dump
  exit
fi

while :; do
  dump || true
  sleep "${BACKUP_INTERVAL_SECONDS:-86400}"
done

# Every version of the published sites, as git bundles. Sourced by backup.sh and restore.sh.
#
#   <folder>/<site>/000001.bundle, 000002.bundle, …
#
# Each site is a git repository of its own, and each bundle holds the commits since the one before:
# small files that never change, which the encrypted backup takes off the machine once. `git` alone
# opens them: fetch them in order into an empty repository. The repositories themselves are working
# copies in $WORK, rebuilt from the bundles when lost.

HISTORY_BRANCH=published
HISTORY_MAX_MB=${BACKUP_HISTORY_MAX_MB:-500}
HISTORY_SKIP=${BACKUP_HISTORY_SKIP-pr-*}

site_git() { # <repository> <git arguments...>
  repository=$1
  shift
  # One thread and little memory: the container has 512 MB. Large files are stored as they are.
  GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 git --git-dir="$repository" \
    -c user.name=backup -c user.email=backup@localhost -c gc.autoDetach=false \
    -c core.protectNTFS=false -c core.protectHFS=false \
    -c pack.threads=1 -c pack.windowMemory=64m -c core.bigFileThreshold=20m "$@"
}

site_files() { # <repository> <the site's files> <git arguments...>: commands that read or write them
  (cd "$2" && repository=$1 files=$2 && shift 2 && site_git "$repository" --work-tree="$files" "$@")
}

new_repository() { # <repository>
  rm -rf "$1"
  mkdir -p "$1"
  site_git "$1" init --quiet --bare --initial-branch="$HISTORY_BRANCH" || return 1
  # The bytes that were published, whatever a .gitattributes among a site's files says.
  mkdir -p "$1/info"
  echo '* -text -filter -ident -working-tree-encoding' >"$1/info/attributes"
}

rebuild_repository() { # <folder of one site's bundles> <repository>
  new_repository "$2" || return 1
  for bundle in "$1"/*.bundle; do
    [ -e "$bundle" ] || return 0
    site_git "$2" fetch --quiet "$bundle" "+refs/heads/*:refs/heads/*" ||
      { err "history: $bundle cannot be read"; return 1; }
  done
}

skipped() { # <site>
  # Names with other characters are no host names. No globbing: the patterns are for `case`.
  case "$1" in *[!a-z0-9.-]* | .*) return 0 ;; esac
  set -f
  for pattern in $HISTORY_SKIP; do
    # shellcheck disable=SC2254 # a pattern, on purpose
    case "$1" in $pattern) set +f; return 0 ;; esac
  done
  set +f
  return 1
}

record_site() { # <site> <its files> <folder of its bundles> <repository>
  mkdir -p "$3"
  # Left by a run that was killed. Only one runs at a time, so nobody holds them.
  if [ -d "$4" ]; then find "$4" -name '*.lock' -delete; fi
  last=$(find "$3" -name '*.bundle' | sort | tail -n 1)
  recorded=""
  if [ -n "$last" ]; then
    recorded=$(site_git "$4" bundle list-heads "$last" 2>/dev/null | awk 'NR == 1 { print $1 }')
    [ -n "$recorded" ] || { err "history: $last cannot be read"; return 1; }
  fi
  if [ -z "$last" ] || ! site_git "$4" cat-file -e "$recorded" 2>/dev/null; then
    rebuild_repository "$3" "$4" || return 1
  fi

  # --force: a .gitignore among a site's files is one of them, not an instruction.
  site_files "$4" "$2" add --all --force . || return 1
  # Every file, or no version at all: one that lacks some would remove them when it is restored.
  added=$(site_git "$4" ls-files -z | tr -cd '\0' | wc -c)
  present=$(find "$2" ! -type d -print0 | tr -cd '\0' | wc -c)
  [ "$added" = "$present" ] || { err "history: git took $added of the $present files of $1"; return 1; }
  head=$(site_git "$4" rev-parse --quiet --verify "refs/heads/$HISTORY_BRANCH" || true)
  if [ -z "$head" ] || ! site_git "$4" diff --cached --quiet "$head" --; then
    site_files "$4" "$2" commit --quiet --allow-empty -m "$1" || return 1
    head=$(site_git "$4" rev-parse "refs/heads/$HISTORY_BRANCH")
  fi
  [ "$head" != "$recorded" ] || return 0

  number=$(basename "${last:-000000.bundle}" .bundle | sed 's/^0*//')
  next=$3/$(printf '%06d' $((${number:-0} + 1))).bundle
  site_git "$4" bundle create --quiet "$next.tmp" ${recorded:+"$recorded.."}"$HISTORY_BRANCH" || return 1
  mv "$next.tmp" "$next"
  say "history: a new version of $1"
  if [ "$next" != "$3/000001.bundle" ] && [ "$(du -sm "$3" | cut -f1)" -gt "$HISTORY_MAX_MB" ]; then
    # The versions before stay in the older snapshots, as long as those are kept.
    say "history: $1 is over $HISTORY_MAX_MB MB and starts again from today's version"
    find "$3" -type f -delete
    new_repository "$4" && record_site "$1" "$2" "$3" "$4"
  fi
}

# A site that fails is written to history-failed, and does not cost the others theirs.
record_history() { # <the sites' folder> <folder for the bundles>
  : >"$WORK/history-failed"
  for files in "$1"/*/; do
    [ -d "$files" ] || continue
    site=$(basename "$files")
    if skipped "$site"; then continue; fi
    if [ -n "$(find "$files" -iname .git | head -n 1)" ]; then
      # git takes no file of that name, nor what lies beside it in a folder.
      err "history: $site is LEFT OUT: a .git is published in it"
      continue
    fi
    rm -f "$2/$site"/*.tmp
    repository=$WORK/history/$site.git
    # Once more from the bundles: a repository damaged by a crash is only a working copy.
    (record_site "$site" "${files%/}" "$2/$site" "$repository") || {
      rm -rf "$repository"
      (record_site "$site" "${files%/}" "$2/$site" "$repository") || echo "$site" >>"$WORK/history-failed"
    }
  done
}

# Every site's repository comes back from its bundles, and holds every object.
history_opens() { # <folder>
  for bundles in "$1"/*/; do
    { rebuild_repository "${bundles%/}" "$WORK/history-check.git" &&
      site_git "$WORK/history-check.git" fsck --connectivity-only >/dev/null 2>&1; } ||
      { err "history: $(basename "$bundles") cannot be rebuilt"; rm -rf "$WORK/history-check.git"; return 1; }
  done
  rm -rf "$WORK/history-check.git"
}

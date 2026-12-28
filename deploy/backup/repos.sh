# Copies of git repositories, for the day GitHub, or our account there, is lost. Sourced by backup.sh.
#
#   <folder>/<owner>/<name>.git    a bare repository: every branch, tag and their history
#
# Kept as repositories and not as bundles: each fetch adds a pack and changes no older one (gc is
# off), so the encrypted backup stores only what is new. `git clone <owner>/<name>.git` opens one.
# Issues, pull requests and releases are GitHub's and are not in them.

# shellcheck disable=SC2034 # read by backup.sh
REPOS_EVERY=${BACKUP_REPOS_SECONDS:-604800}

repo_git() { # <repository> <git arguments...>
  repository=$1
  shift
  # The token goes to github.com only, and not on a command line, where `ps` would show it.
  # shellcheck disable=SC2016 # expanded by the shell git starts
  GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 git --git-dir="$repository" \
    -c gc.auto=0 -c maintenance.auto=false -c fetch.unpackLimit=1 \
    -c pack.threads=1 -c pack.windowMemory=64m -c core.bigFileThreshold=20m \
    -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 \
    -c credential.https://github.com.helper='!f() { [ "$1" = get ] && [ -n "$BACKUP_REPOS_TOKEN" ] && printf "username=x-access-token\npassword=%s\n" "$BACKUP_REPOS_TOKEN"; }; f' "$@"
}

copy_repo() { # <address> <repository>
  if ! repo_git "$2" rev-parse --is-bare-repository >/dev/null 2>&1; then
    rm -rf "$2"
    mkdir -p "$2"
    repo_git "$2" init --quiet --bare || return 1
  fi
  # Left by a run that was killed. Only one runs at a time, so nobody holds them.
  find "$2" -name '*.lock' -delete
  # Not --atomic: git then refuses, on every run, a branch `x` that became `x/y`.
  repo_git "$2" fetch --quiet --prune --no-write-fetch-head "$1" \
    '+refs/heads/*:refs/heads/*' '+refs/tags/*:refs/tags/*' || return 1
  # The branch a clone starts on.
  main=$(repo_git "$2" ls-remote --symref "$1" HEAD | awk '$1 == "ref:" { print $2; exit }')
  [ -z "$main" ] || repo_git "$2" symbolic-ref HEAD "$main"
  [ -n "$(repo_git "$2" for-each-ref --count=1)" ] || { err "repos: $1 is empty"; return 1; }
}

# A repository that fails is written to repos-failed, and does not cost the others theirs.
copy_repos() { # <folder>
  : >"$WORK/repos-failed"
  for address in ${BACKUP_REPOS:-}; do
    name=$(printf '%s' "$address" | sed -nE 's#^(https|file)://.*/([A-Za-z0-9_-][A-Za-z0-9._-]*/[A-Za-z0-9_-][A-Za-z0-9._-]*)$#\2#p')
    if [ -z "$name" ]; then
      err "BACKUP_REPOS: not the address of a repository: $address"
      echo "$address" >>"$WORK/repos-failed"
      continue
    fi
    (copy_repo "$address" "$1/${name%.git}.git") || echo "$name" >>"$WORK/repos-failed"
  done
}

repos_open() { # <folder>
  find "$1" -type d -name '*.git' -prune | while read -r repository; do
    repo_git "$repository" fsck --connectivity-only >/dev/null 2>&1 ||
      { err "repos: $repository is damaged"; return 1; }
  done
}

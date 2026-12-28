#!/usr/bin/env sh
# The backup, end to end, on this machine: small stand-ins of every service are filled, backed up
# into a second S3 service, wiped, restored and compared. Then everything it made is removed.
#
#   deploy/backup/smoke-test.sh       # needs Docker; builds the image; about a minute and a half
#
# It names its own networks, volumes and containers (prefix below), so it can run beside a real
# deployment. No name of ours is used: the restored sites go to another endpoint and bucket.
set -eu
cd "$(dirname "$0")"

P=backup-smoke
T=$(mktemp -d)
RUSTFS=rustfs/rustfs:v1.0.0-rc.5
# Where the sites would move: the restore and the copy both write into this one.
RUSTFS_STABLE=rustfs/rustfs:1.0.7
PG=postgres:16.13-alpine
IMAGE=${BACKUP_IMAGE:-httpeers-backup:smoke}
KEY=smoke
SECRET=$(openssl rand -hex 16)

compose() { docker compose --env-file "$T/backup.env" -f compose.yml "$@"; }
backup() { compose exec -T backup backup "$@"; }
restore() { compose run --rm -T restore "$@"; }
s3() { # rclone against the stand-ins: `live:`, `store:` and `new:`
  docker run --rm -i --network "$P-edge" -v "$T/s3:/s3" --entrypoint sh "$IMAGE" -c '
    for r in LIVE STORE NEW; do
      host=$(echo $r | tr A-Z a-z)
      export RCLONE_CONFIG_${r}_TYPE=s3 RCLONE_CONFIG_${r}_PROVIDER=Other RCLONE_CONFIG_${r}_FORCE_PATH_STYLE=true \
        RCLONE_CONFIG_${r}_ENDPOINT=http://s3-$host:9000 RCLONE_CONFIG_${r}_REGION=us-east-1 \
        RCLONE_CONFIG_${r}_ACCESS_KEY_ID='$KEY' RCLONE_CONFIG_${r}_SECRET_ACCESS_KEY='"$SECRET"'
    done
    rclone --log-level ERROR "$@"' rclone "$@"
}
sql() { docker exec -i "$P-$1" psql -q -v ON_ERROR_STOP=1 -U "$1" -d "$1" -At; }

cleanup() {
  compose --profile restore down -v --remove-orphans >/dev/null 2>&1 || true
  docker rm -fv "$P-s3-live" "$P-s3-store" "$P-s3-new" "$P-umami" "$P-litellm" >/dev/null 2>&1 || true
  docker volume rm "$P-relay" "$P-caddy" >/dev/null 2>&1 || true
  docker network rm "$P-edge" "$P-umami" "$P-llm" >/dev/null 2>&1 || true
  # Files the containers wrote belong to root.
  docker run --rm -v "$T:/t" --entrypoint sh "$PG" -c 'find /t -mindepth 1 -delete' >/dev/null 2>&1 || true
  rm -rf "$T"
}
trap cleanup EXIT
fail() {
  echo "SMOKE FAILED: $*" >&2
  compose logs --tail 40 >&2 || true
  exit 1
}
ok() { echo "ok: $*"; }
expect_failure() { # <what must be said> <command...>
  said=$1
  shift
  if "$@" >"$T/out" 2>&1; then cat "$T/out"; fail "'$*' succeeded"; fi
  grep -q "$said" "$T/out" || { cat "$T/out"; fail "'$*' did not say '$said'"; }
}

if [ -z "${BACKUP_IMAGE:-}" ]; then docker build -q -t "$IMAGE" . >/dev/null; fi

# ── The stand-ins ──
for n in edge umami llm; do docker network create "$P-$n" >/dev/null; done
docker volume create "$P-relay" >/dev/null
docker volume create "$P-caddy" >/dev/null
for n in live store new; do
  image=$RUSTFS
  if [ "$n" = new ]; then image=$RUSTFS_STABLE; fi
  docker run -d --name "$P-s3-$n" --network "$P-edge" --network-alias "s3-$n" \
    -e RUSTFS_ACCESS_KEY="$KEY" -e RUSTFS_SECRET_KEY="$SECRET" -e RUSTFS_VOLUMES=/data \
    -e RUSTFS_ADDRESS=0.0.0.0:9000 -e RUSTFS_CONSOLE_ENABLE=false "$image" >/dev/null
done
docker run -d --name "$P-umami" --network "$P-umami" --network-alias umami-db \
  -e POSTGRES_USER=umami -e POSTGRES_DB=umami -e POSTGRES_PASSWORD=pw-umami "$PG" >/dev/null
docker run -d --name "$P-litellm" --network "$P-llm" --network-alias postgres \
  -e POSTGRES_USER=litellm -e POSTGRES_DB=litellm -e POSTGRES_PASSWORD=pw-llm "$PG" >/dev/null

mkdir -p "$T/edge" "$T/umami" "$T/llm/data/hub" "$T/restored" "$T/s3/site.example" "$T/s3/other.example/a b"
printf 'S3_ACCESS_KEY_ID=%s\nS3_SECRET_ACCESS_KEY="%s"\nS3_BUCKET=live-sites\nS3_ENDPOINT=http://s3-live:9000\n' "$KEY" "$SECRET" >"$T/edge/.env"
echo "example.test { respond ok }" >"$T/edge/Caddyfile"
echo "not a setting" >"$T/edge/data.bin"
echo "UMAMI_DB_PASSWORD=pw-umami" >"$T/umami/.env"
echo "POSTGRES_PASSWORD=pw-llm" >"$T/llm/.env"
ln -s releases/abc "$T/llm/current"
echo hub-key >"$T/llm/data/hub/hub.key"
echo "<h1>site</h1>" >"$T/s3/site.example/index.html"
echo "é" >"$T/s3/other.example/a b/ü.txt"
head -c 7000000 /dev/urandom >"$T/s3/other.example/big.bin"
docker run --rm -v "$P-relay:/r" -v "$P-caddy:/c" --entrypoint sh "$PG" -c \
  'mkdir -p /r/.httpeers /c/caddy; echo relay-key >/r/.httpeers/relay.key; chown -R 1000:1000 /r; chmod 600 /r/.httpeers/relay.key; echo cert >/c/caddy/cert.pem'

cat >"$T/backup.env" <<ENV
BACKUP_ENV_FILE=$T/backup.env
BACKUP_PROJECT=$P
BACKUP_IMAGE=$IMAGE
RESTIC_REPOSITORY=s3:http://s3-store:9000/backups
RESTIC_PASSWORD=smoke
AWS_ACCESS_KEY_ID=$KEY
AWS_SECRET_ACCESS_KEY=$SECRET
AWS_DEFAULT_REGION=us-east-1
BACKUP_EDGE_DIR=$T/edge
BACKUP_UMAMI_DIR=$T/umami
BACKUP_LLM_DIR=$T/llm
BACKUP_RESTORE_DIR=$T/restored
BACKUP_EDGE_NETWORK=$P-edge
BACKUP_UMAMI_NETWORK=$P-umami
BACKUP_LLM_NETWORK=$P-llm
BACKUP_RELAY_VOLUME=$P-relay
BACKUP_CADDY_VOLUME=$P-caddy
BACKUP_COPY_ENDPOINT=http://s3-new:9000
BACKUP_COPY_BUCKET=moved
BACKUP_COPY_ACCESS_KEY_ID=$KEY
BACKUP_COPY_SECRET_ACCESS_KEY=$SECRET
ENV

i=0
until s3 mkdir live:live-sites 2>/dev/null && s3 mkdir store:backups 2>/dev/null && s3 lsd new: 2>/dev/null; do
  i=$((i + 1)); [ "$i" -lt 30 ] || fail "the S3 stand-ins do not answer"; sleep 1
done
s3 copy /s3 live:live-sites
# Streamed, so uploaded in pieces: the storage then has no MD5 to compare it by.
blob() { head -c 300000 /dev/zero | tr '\0' "$1"; }
blob A | s3 rcat live:live-sites/site.example/streamed.bin
blob A >"$T/s3/site.example/streamed.bin"
for db in umami litellm; do
  i=0
  until docker exec "$P-$db" pg_isready -q -h 127.0.0.1 -U $db; do
    i=$((i + 1)); [ "$i" -lt 30 ] || fail "PostgreSQL ($db) does not answer"; sleep 1
  done
done
echo "create table website(id int primary key, name text); insert into website values (1,'one'),(2,'two');" | sql umami
echo "create table \"LiteLLM_VerificationToken\"(token text primary key); insert into \"LiteLLM_VerificationToken\" values ('t1');" | sql litellm

# ── 1. The daemon makes the first backup by itself, checks it, and is healthy ──
compose up -d backup 2>/dev/null
i=0
until compose logs backup 2>/dev/null | grep -qE "VERIFY (OK|FAILED)|BACKUP FAILED"; do
  i=$((i + 1)); [ "$i" -lt 60 ] || fail "no first backup"; sleep 1
done
compose logs backup | grep -q "BACKUP OK" || fail "the first backup failed"
compose logs backup | grep -q "VERIFY OK" || fail "the first check failed"
backup healthy || fail "unhealthy after a good backup"
[ "$(backup list | grep -cE ' (sites|history|umami|llm|relay|caddy|config) ')" = 7 ] || fail "not seven snapshots"
left=$(compose exec -T backup find /work/stage /work/verify -mindepth 1 -maxdepth 1 2>/dev/null)
[ "$left" = "/work/stage/history
/work/stage/sites" ] || fail "copies with secrets were left behind: $left"
s3 cat --include '*' store:backups >"$T/stored"
if grep -qaE "relay-key|pw-umami|$SECRET" "$T/stored"; then fail "a secret is readable in the store"; fi
ok "first backup made, checked and encrypted"

# ── 2. A part that fails: the others are stored, the run fails, nothing empty is stored ──
docker stop -t 1 "$P-umami" >/dev/null
s3 deletefile live:live-sites/site.example/index.html
echo "changed" | s3 rcat live:live-sites/new.txt
blob B | s3 rcat live:live-sites/site.example/streamed.bin
expect_failure "BACKUP FAILED: umami" backup once
[ "$(backup list | grep -c ' umami ')" = 1 ] || fail "a failed part was stored"
[ "$(backup list | grep -c ' sites ')" = 2 ] || fail "the sites were not stored beside a failing part"
compose exec -T backup sh -c 'restic restore -q --tag sites latest:/work/stage/sites --target /tmp/s &&
  tr -d B </tmp/s/bucket/site.example/streamed.bin | cmp - /dev/null' || fail "a file replaced by one of the same size was not backed up"
docker start "$P-umami" >/dev/null
[ "$(backup history site.example | grep -c 'changed')" = 2 ] || fail "the change of a site is not a version of it"
[ "$(backup history other.example | grep -c 'changed')" = 1 ] || fail "a site without a change has a new version"
ok "a failing part does not stop the others, and fails the run"

# ── 2b. Every version of a site stays, comes back, and opens with git alone ──
i=0
until docker exec "$P-umami" pg_isready -q -h 127.0.0.1 -U umami; do i=$((i + 1)); [ "$i" -lt 30 ] || fail "umami-db"; sleep 1; done
bundles() { compose exec -T backup sh -c 'cd /work/stage/history && find . -name "*.bundle" | sort | xargs md5sum'; }
bundles >"$T/bundles"
# As a site could hold them: git's own settings are files like any other.
mkdir -p "$T/s3/odd.example"
printf '*\n' >"$T/s3/odd.example/.gitignore"
printf '* text eol=lf\n' >"$T/s3/odd.example/.gitattributes"
printf 'a\r\nb\r\n' >"$T/s3/odd.example/crlf.txt"
s3 copy /s3/odd.example live:live-sites/odd.example
s3 copy /s3/odd.example live:live-sites/pr-7-odd.example
backup once >/dev/null 2>&1 || fail "backup with an odd site"
bundles | grep -v odd.example | cmp - "$T/bundles" || fail "a day without a change changed the history"
if backup history | grep -q pr-7; then fail "a preview is in the history"; fi
odd=$(backup history odd.example | awk 'NR == 1 { print $1 }')
first=$(backup history site.example | awk '/^[0-9a-f]+  / { v = $1 } END { print v }')
restore site odd.example "$odd" /restored/odd || fail "restore a version into a folder"
restore site site.example "$first" /restored/first || fail "restore the first version into a folder"
docker run --rm -v "$T:/t" --entrypoint sh "$PG" -ec '
  cmp /t/s3/odd.example/crlf.txt /t/restored/odd/crlf.txt
  cmp /t/s3/odd.example/.gitignore /t/restored/odd/.gitignore
  cmp /t/s3/site.example/index.html /t/restored/first/index.html
  cmp /t/s3/site.example/streamed.bin /t/restored/first/streamed.bin' || fail "a version differs from what was published"
expect_failure "REFUSED" restore site site.example "$first"
expect_failure "no version" restore site site.example 0123abcd --force
restore site site.example "$first" --force || fail "restore a version into the storage"
s3 cat live:live-sites/site.example/index.html | grep -q "<h1>site</h1>" || fail "the earlier version is not published"
[ -n "$(s3 lsf live:live-sites/other.example)" ] || fail "restoring one site touched another"
rm -f "$T/bundles"
# A run that was killed leaves its locks, or a damaged repository; a site git cannot take.
compose exec -T backup sh -c 'touch /work/history/site.example.git/index.lock; echo broken >/work/history/odd.example.git/HEAD'
s3 copyto /s3/odd.example/crlf.txt live:live-sites/odd.example/more.txt
s3 copyto /s3/odd.example/crlf.txt live:live-sites/git.example/a/.git/HEAD
s3 copyto /s3/odd.example/crlf.txt "live:live-sites/odd.example/git~1"
backup once >"$T/out" 2>&1 || { cat "$T/out"; fail "backup after a killed run"; }
grep -q "git.example is LEFT OUT" "$T/out" || fail "a site with a .git is not named"
[ "$(backup history site.example | grep -c changed)" = 3 ] || fail "a lock stopped the history"
[ "$(backup history odd.example | grep -c changed)" = 2 ] || fail "a damaged repository stopped the history"
s3 purge live:live-sites/git.example
compose exec -T backup rm -rf /work/history /work/stage/history
# Its recovery is cut off half way: nothing of it may count as the history.
# shellcheck disable=SC2016 # expanded inside the container
expect_failure "FAILED: history" compose exec -T -e BACKUP_PARTS="sites history" backup sh -c '
  mkdir /tmp/cut; real=$(command -v restic)
  printf "#!/bin/sh\ncase \"\$*\" in\nrestore*history*) %s \"\$@\"; find /work -name 000002.bundle -delete; exit 1;;\nesac\nexec %s \"\$@\"\n" "$real" "$real" >/tmp/cut/restic
  chmod +x /tmp/cut/restic; PATH=/tmp/cut:$PATH backup once'
backup once >/dev/null 2>&1 || fail "backup after the history was lost here"
[ "$(backup history site.example | grep -c 'changed')" = 3 ] || fail "the history did not continue from the stored one"
backup verify >/dev/null 2>&1 || fail "the history does not pass the check"
echo "<h1>later</h1>" | s3 rcat live:live-sites/odd.example/index.html
compose exec -T -e BACKUP_HISTORY_MAX_MB=0 -e BACKUP_PARTS="sites history" backup backup once >"$T/out" 2>&1 || { cat "$T/out"; fail "a history over its limit"; }
grep -q "odd.example is over" "$T/out" || { cat "$T/out"; fail "a history over its limit goes on"; }
[ "$(backup history odd.example | grep -c changed)" = 1 ] || fail "a history over its limit does not start again"
[ "$(backup history site.example | grep -c changed)" = 3 ] || fail "another site lost its history"
ok "every version of a site is kept, restored and opened by git; a day without a change adds nothing"
compose exec -T -e BACKUP_HOST=earlier -e BACKUP_PARTS=relay backup backup once >/dev/null 2>&1 || fail "backup of another host"
expect_failure "NOT FETCHED: sites history" compose run --rm -T -e BACKUP_HOST=earlier restore fetch all /restored/earlier
grep -q "fetched relay" "$T/out" || fail "a part that is missing cost the others"

# ── 2c. Copies of git repositories, once a week ──
# shellcheck disable=SC2016 # expanded inside the container
compose exec -T backup sh -ec 'export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
  for r in one two; do
    git init -q -b trunk /tmp/hub/owner/$r; cd /tmp/hub/owner/$r
    echo $r >file; git add .; git commit -qm first; git tag v1; git branch other
  done'
repos() { # <more repositories> <command>: the backup of the repositories alone
  compose exec -T -e BACKUP_PARTS=repos -e BACKUP_REPOS_TOKEN=smoke-token \
    -e BACKUP_REPOS="file:///tmp/hub/owner/one file:///tmp/hub/owner/two $1" backup backup "$2"
}
repos "" once >"$T/out" 2>&1 || { cat "$T/out"; fail "backup of the repositories"; }
packs() { compose exec -T backup sh -c 'cd /work/stage/repos && find . -name "*.pack" | sort | xargs md5sum'; }
packs >"$T/packs"
compose exec -T backup sh -ec 'cd /tmp/hub/owner/one; git branch -D other; git branch other/deeper; echo more >more; git add .; git -c user.name=t -c user.email=t@t commit -qm second'
repos "" once >/dev/null 2>&1 || fail "a second run in the same week"
packs | cmp - "$T/packs" || fail "the repositories were copied again within the week"
compose exec -T backup rm /work/state/repos
expect_failure "except the newest version of: owner/gone" repos file:///tmp/hub/owner/gone once
if compose exec -T backup grep owner/one /work/repos-failed; then fail "a renamed branch stops the copy"; fi
[ "$(packs | grep -cxFf "$T/packs")" = "$(wc -l <"$T/packs")" ] || fail "an older pack changed"
[ "$(packs | wc -l)" -gt "$(wc -l <"$T/packs")" ] || fail "the new commit was not copied"
repos "" verify >"$T/out" 2>&1 || { cat "$T/out"; fail "the repositories do not pass the check"; }
restore fetch repos /restored || fail "fetch the repositories"
docker run --rm -v "$T:/t" --entrypoint sh "$IMAGE" -ec 'git config --global safe.directory "*"
  git clone -q /t/restored/repos/owner/one.git /tmp/one; cd /tmp/one
  [ "$(cat file more | tr "\n" " ")" = "one more " ]
  [ "$(git branch --show-current)" = trunk ]
  git rev-parse -q --verify v1 >/dev/null; git rev-parse -q --verify origin/other/deeper >/dev/null
  if grep -rq smoke-token /t/restored/repos; then echo "the token is in a copy"; exit 1; fi' || fail "a repository does not come back whole"
ok "git repositories are copied weekly, a missing one is named, and git clones the copy"
s3 purge live:live-sites/odd.example
s3 purge live:live-sites/pr-7-odd.example
rm -rf "$T/s3/odd.example"

# ── 3. No backup for too long, or a wrong password: visible ──
compose exec -T backup sh -c 'cp /work/state/backup /work/state/was; echo 1000 >/work/state/backup'
expect_failure "no complete backup" backup healthy
compose exec -T backup mv /work/state/was /work/state/backup
expect_failure "BACKUP FAILED" compose exec -T -e RESTIC_PASSWORD=wrong backup backup once
ok "an old backup and a wrong password are reported"

# ── 4. Nothing is overwritten without --force ──
for part in sites umami llm-db llm-hub relay caddy; do
  i=0
  until docker exec "$P-umami" pg_isready -q -h 127.0.0.1 -U umami; do i=$((i + 1)); [ "$i" -lt 30 ] || fail "umami-db"; sleep 1; done
  expect_failure "REFUSED" restore $part
done
ok "a restore refuses to overwrite"

# ── 5. A restore that cannot read the backup fails, and leaves what is there alone ──
relay_key() { docker run --rm -v "$P-relay:/r" --entrypoint cat "$PG" /r/.httpeers/relay.key; }
for part in relay caddy llm-hub; do
  for force in "" --force; do
    if compose run --rm -T -e RESTIC_PASSWORD=wrong restore $part $force >"$T/out" 2>&1; then
      cat "$T/out"; fail "restore $part $force succeeded with a wrong password"
    fi
    if grep -q RESTORED "$T/out"; then fail "restore $part says RESTORED after a failure"; fi
  done
done
# A second file whose data then goes missing from the repository: the key alone still arrives.
docker run --rm -v "$P-relay:/r" --entrypoint sh "$PG" -c 'head -c 3000000 /dev/urandom >/r/extra'
s3 copy store:backups store:kept
compose exec -T -e BACKUP_PARTS=relay backup backup once >/dev/null 2>&1 || fail "backup of the relay alone"
big=$(s3 lsf -R --files-only --format sp --separator ' ' store:backups/data | sort -n | awk '$1 > 2900000 && $1 < 3200000 {print $2}' | tail -n 1)
[ -n "$big" ] || fail "no pack to remove"
s3 deletefile "store:backups/data/$big"
if restore relay --force >"$T/out" 2>&1; then cat "$T/out"; fail "a damaged backup was restored"; fi
[ "$(relay_key)" = relay-key ] || fail "a failed restore touched the relay's key"
[ "$(docker run --rm -v "$P-relay:/r" --entrypoint sh "$PG" -c 'wc -c </r/extra')" = 3000000 ] || fail "a failed restore replaced live data"
s3 sync store:kept store:backups
ok "a restore that fails says so and touches nothing"

# ── 5b. The live sites move to another service, a stable RustFS, without a backup ──
restore copy-sites >"$T/out" 2>&1 || { cat "$T/out"; fail "copy-sites"; }
s3 check --download live:live-sites new:moved || fail "the copied sites differ"
s3 deletefile live:live-sites/other.example/big.bin
echo stale | s3 rcat new:moved/stale.example/index.html
expect_failure "REFUSED" restore copy-sites
[ "$(s3 cat new:moved/stale.example/index.html)" = stale ] || fail "a refused copy wrote something"
restore copy-sites --force >/dev/null 2>&1 || fail "copy-sites again, before the switch"
s3 check --download live:live-sites new:moved || fail "the second copy differs"
cp "$T/backup.env" "$T/backup.env.kept"
echo BACKUP_SITES_BUCKET=empty >>"$T/backup.env"
s3 mkdir live:empty
expect_failure "missing: a site in the bucket empty" restore copy-sites --force
cat >>"$T/backup.env" <<ENV
BACKUP_SITES_BUCKET=moved
BACKUP_SITES_ENDPOINT=http://s3-new:9000
ENV
expect_failure "both are" restore copy-sites --force
mv "$T/backup.env.kept" "$T/backup.env"
[ -n "$(s3 lsf new:moved)" ] || fail "a refused copy emptied the target"
ok "the live sites are copied to a stable RustFS and compared; an empty source or itself is refused"

# ── 6. Everything is lost; everything comes back, the sites on ANOTHER S3 service ──
sites_snapshot=$(backup list | awk '/ sites /{print $1; exit}')
echo "drop table website; create table newer(id int);" | sql umami
echo 'drop table "LiteLLM_VerificationToken";' | sql litellm
docker run --rm -v "$P-relay:/r" -v "$P-caddy:/c" -v "$T/llm/data/hub:/h" --entrypoint sh "$PG" -c \
  'find /r /c /h -mindepth 1 -delete'
cat >>"$T/backup.env" <<ENV
BACKUP_SITES_ENDPOINT=http://s3-new:9000
BACKUP_SITES_BUCKET=renamed-sites
ENV
restore sites --snapshot "$sites_snapshot" --rename other.example=wrong.test --rename example=example.test || fail "restore sites"
restore umami --force || fail "restore umami"
for part in llm-db llm-hub relay caddy; do restore $part || fail "restore $part"; done
restore fetch config /restored || fail "fetch config"

mv "$T/s3/site.example" "$T/s3/site.example.test"
mv "$T/s3/other.example" "$T/s3/wrong.test"
s3 check --download /s3 new:renamed-sites || fail "the sites differ"
[ "$(echo 'select string_agg(name, $$,$$ order by id) from website' | sql umami)" = one,two ] || fail "Umami's data differs"
[ "$(echo "select count(*) from information_schema.tables where table_name = 'newer'" | sql umami)" = 0 ] || fail "--force left a newer table"
[ "$(echo 'select token from "LiteLLM_VerificationToken"' | sql litellm)" = t1 ] || fail "LiteLLM's data differs"
docker run --rm -v "$P-relay:/r" -v "$P-caddy:/c" -v "$T:/t" --entrypoint sh "$PG" -ec '
  [ "$(cat /r/.httpeers/relay.key)" = relay-key ]
  [ "$(stat -c "%u %a" /r/.httpeers/relay.key)" = "1000 600" ]
  [ "$(stat -c %u /r)" = 1000 ]
  [ "$(cat /c/caddy/cert.pem)" = cert ]
  [ "$(cat /t/llm/data/hub/hub.key)" = hub-key ]
  cmp /t/edge/.env /t/restored/config/edge/.env
  cmp /t/edge/Caddyfile /t/restored/config/edge/Caddyfile
  [ "$(cat /t/restored/config/llm/current)" = releases/abc ]
  [ ! -e /t/restored/config/edge/data.bin ]' || fail "keys, certificates or settings differ"
ok "every part restored and compared, the sites on another service, bucket and names"
echo "SMOKE OK"

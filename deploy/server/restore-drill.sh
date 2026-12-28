#!/usr/bin/env sh
# A whole server is lost and comes back on a new one, under other domain names: the real relay,
# sites server, Umami and RustFS, prepared by bootstrap.sh, run by deploy.sh, backed up into a
# second RustFS, brought back by restore.sh. About five minutes.
#
#   sudo SMOKE_ON_THIS_MACHINE=1 deploy/server/restore-drill.sh
#
# Like smoke-test.sh, only for a machine to throw away. Not covered: the LLM appliance (its restore
# is tested with a stand-in, deploy/backup/smoke-test.sh), certificates and DNS.
set -eu
cd "$(dirname "$0")/../.."
if [ "${SMOKE_ON_THIS_MACHINE:-}" != 1 ] || [ "$(id -u)" != 0 ]; then
  echo "as root, with SMOKE_ON_THIS_MACHINE=1, on a machine to throw away" >&2
  exit 2
fi
VOLUMES="httpeers_relay_key httpeers_rustfs_data httpeers_umami_db httpeers_caddy_data"
for v in $VOLUMES; do
  if docker volume inspect "$v" >/dev/null 2>&1; then echo "$v exists here: not a machine to throw away" >&2; exit 2; fi
done

T=$(mktemp -d)
chmod 755 "$T"
WHO=drilldeploy REGISTRY=localhost:5055 IMAGE=httpeers-backup:drill
SHA=$(printf 'd%.0s' $(seq 40))
export EDGE_REGISTRY=$REGISTRY

lose_the_server() {
  for dir in "$T/$1/backup" "$T/$1/umami" "$T/$1"; do
    (cd "$dir" 2>/dev/null && docker compose down -v --remove-orphans >/dev/null 2>&1) || true
  done
  # shellcheck disable=SC2086
  docker volume rm $VOLUMES >/dev/null 2>&1 || true
  userdel -r "$WHO" >/dev/null 2>&1 || true
  rm -rf "${T:?}/$1"
}
LOOP=""
cleanup() {
  [ -z "$LOOP" ] || kill "$LOOP" 2>/dev/null || true
  docker rm -fv drill-store drill-registry >/dev/null 2>&1 || true
  lose_the_server new
  lose_the_server old
  docker network rm httpeers-llm_appliance httpeers-restore-edge httpeers_edge >/dev/null 2>&1 || true
  rm -rf "$T"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
fail() { echo "DRILL FAILED: $*" >&2; docker ps -a >&2; exit 1; }
ok() { echo "ok: $*"; }

# <old|new>: an environment of its own, with passwords of its own, prepared by bootstrap.sh
prepare() {
  {
    for name in GANDI_BEARER_TOKEN GANDI_CELLB_BEARER_TOKEN S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY \
      UMAMI_DB_PASSWORD UMAMI_APP_SECRET LITELLM_MASTER_KEY LITELLM_SALT_KEY POSTGRES_PASSWORD \
      UI_USERNAME UI_PASSWORD ADMIN_USER ADMIN_PASSWORD ADMIN_HTPASSWD HUB_DOOR_SECRET OPENROUTER_API_KEY; do
      echo "$name=$1$(openssl rand -hex 8)"
    done
    echo "RESTIC_REPOSITORY=s3:http://drill-store:9000/$1"
    echo "RESTIC_PASSWORD=$1-repository"
    echo "AWS_ACCESS_KEY_ID=drill"
    echo "AWS_SECRET_ACCESS_KEY=drill-secret-1"
  } >"$T/$1.secrets"
  node deploy/env/env.mjs write "$T/$1.json" --secrets "$T/$1.secrets" --out "$T/$1.settings" >/dev/null
  # The LLM appliance is not here, and the image is the one built below.
  printf 'BACKUP_PARTS=sites history umami relay caddy config\nBACKUP_IMAGE=%s\nAWS_DEFAULT_REGION=us-east-1\n' "$IMAGE" >>"$T/$1.settings/backup.env"
  # Some of GitHub's machines have a service of their own on port 443.
  printf 'CADDY_HTTP_PORT=18080\nCADDY_HTTPS_PORT=18443\n' >>"$T/$1.settings/edge.env"
  deploy/server/bootstrap.sh --user "$WHO" --path "$T/$1" --llm-path "$T/$1-llm" --no-firewall \
    --settings "$T/$1.settings" ${2:+"$2"} >"$T/out" || { cat "$T/out"; fail "bootstrap of the $1 server"; }
}
peer_id() { docker logs httpeers_relay 2>&1 | grep -oE '12D3[A-Za-z0-9]{40,}' | tail -n 1; }
page() { # <host>: what the sites server answers for it
  docker exec httpeers_sites node -e '
    require("node:http").get({ port: 3000, path: "/", headers: { host: process.argv[1] } }, (r) => {
      process.stdout.write(r.statusCode + " "); r.pipe(process.stdout); })' "$1"
}
sql() { docker exec -i httpeers-stats-umami-db-1 psql -v ON_ERROR_STOP=1 -U umami -d umami -At; }
login() { # does the statistics' own account open, with the password it had?
  docker exec httpeers-stats-umami-1 node -e '
    fetch("http://127.0.0.1:3000/api/auth/login", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "drill", password: "umami" }) }).then((r) => process.exit(r.ok ? 0 : 1))'
}

# ── The two environments: the same deployment, every domain renamed ──
sed -e 's/"name": "example"/"name": "old"/' -e "s#/srv/edge#$T/old#; s#/srv/llm#$T/old-llm#" deploy/env/example.json >"$T/old.json"
sed -e 's/"name": "example"/"name": "new"/' -e 's/example\.net/moved.test/g; s/example\.org/moved-org.test/g; s/example\.com/moved-com.test/g' \
  -e "s#/srv/edge#$T/new#; s#/srv/llm#$T/new-llm#" \
  deploy/env/example.json >"$T/new.json"
docker build -q -t "$IMAGE" deploy/backup >/dev/null
docker network create httpeers-llm_appliance >/dev/null
docker run -d --name drill-registry -p 127.0.0.1:5055:5000 registry:2 >/dev/null
docker run -d --name drill-store --network httpeers-llm_appliance -e RUSTFS_ACCESS_KEY=drill \
  -e RUSTFS_SECRET_KEY=drill-secret-1 -e RUSTFS_VOLUMES=/data -e RUSTFS_ADDRESS=0.0.0.0:9000 \
  -e RUSTFS_CONSOLE_ENABLE=false rustfs/rustfs:v1.0.0-rc.5 >/dev/null
cp -r deploy "$T/deploy"
cp "$T/old.json" "$T/new.json" "$T/deploy/env/"
docker build -q -f deploy/server/Dockerfile -t "$REGISTRY/httpeers-deploy:sha-$SHA" "$T/deploy" >/dev/null
i=0
until docker push -q "$REGISTRY/httpeers-deploy:sha-$SHA" >/dev/null 2>&1; do
  i=$((i + 1)); [ "$i" -lt 20 ] || fail "no registry"; sleep 1
done

# ── 1. The old server, with a site, a visit counter's data and an identity ──
prepare old --new-relay-key
"$T/old/bin/deploy.sh" deploy edge "$SHA" || fail "deploy edge"
"$T/old/bin/deploy.sh" deploy umami "$SHA" || fail "deploy umami"
key=$(sed -n 's/^S3_ACCESS_KEY_ID=//p' "$T/old/.env") secret=$(sed -n 's/^S3_SECRET_ACCESS_KEY=//p' "$T/old/.env")
bucket=$(sed -n 's/^S3_BUCKET=//p' "$T/old/.env")
mkdir -p "$T/sites/one.mesh.example.net" "$T/sites/docs.example.org/a"
echo "<h1>the first site</h1>" >"$T/sites/one.mesh.example.net/index.html"
echo "<h1>the documentation</h1>" >"$T/sites/docs.example.org/index.html"
head -c 6000000 /dev/urandom >"$T/sites/docs.example.org/a/big.bin"
docker run --rm --network httpeers_edge -v "$T/sites:/s:ro" --entrypoint rclone "$IMAGE" copy /s \
  ":s3,provider=Other,force_path_style=true,endpoint='http://rustfs:9000',region=us-east-1,access_key_id=$key,secret_access_key=$secret:$bucket" ||
  fail "publish"
page one.mesh.example.net | grep -q "200 .*first site" || fail "the old server does not serve the site"
echo "insert into website(website_id, name, domain, created_at) values ('00000000-0000-4000-8000-000000000001', 'Drill', 'one.mesh.example.net', now())" | sql >/dev/null
# Not the account every new Umami has.
echo "update \"user\" set username = 'drill' where username = 'admin'" | sql >/dev/null
login || fail "the account does not open on the old server"
identity=$(peer_id)
docker network connect httpeers_edge drill-store
"$T/old/bin/deploy.sh" deploy backup "$SHA" || {
  (cd "$T/old/backup" && docker compose up -d 2>&1 | tail -n 5; docker compose logs --tail 20 backup); fail "deploy backup"
}
i=0
until (cd "$T/old/backup" && docker compose logs backup 2>&1) | grep -qE "VERIFY (OK|FAILED)|BACKUP FAILED"; do
  i=$((i + 1)); [ "$i" -lt 90 ] || fail "no backup"; sleep 1
done
(cd "$T/old/backup" && docker compose logs backup 2>&1) | grep -q "VERIFY OK" || {
  (cd "$T/old/backup" && docker compose logs --tail 20 backup); fail "the backup"
}
cp "$T/old/backup/.env" "$T/old-backup.env"
docker network disconnect httpeers_edge drill-store
ok "the old server runs and is backed up into another RustFS"

# ── 2. It is lost, and a new one is prepared under other names and passwords ──
lose_the_server old
prepare new
restore() {
  deploy/server/restore.sh --from "$T/old-backup.env" --commit "$SHA" --path "$T/new" --llm-path "$T/new-llm" \
    --rename example.net=moved.test --rename example.org=moved-org.test "$@"
}
# The store is a provider elsewhere: reachable from every network there is.
provider_elsewhere() {
  (while [ -d "$T" ]; do
    for n in httpeers-restore-edge httpeers_edge; do docker network connect "$n" drill-store 2>/dev/null || true; done
    sleep 0.2
  done) &
  LOOP=$!
}
provider_elsewhere
start=$(date +%s)
restore >"$T/out" 2>&1 || { cat "$T/out"; fail "the restore"; }
grep -E '^──|site ' "$T/out"
ok "restored with one command in $(($(date +%s) - start)) seconds"

# ── 3. The same deployment, under its new names ──
[ "$(peer_id)" = "$identity" ] || fail "the relay has another identity"
page one.mesh.moved.test | grep -q "200 .*first site" || fail "the first site is not served under its new name"
page docs.moved-org.test | grep -q "200 .*documentation" || fail "the second site is not served under its new name"
[ "$(page one.mesh.example.net | cut -c1-3)" = 404 ] || fail "the old name is still served"
docker exec httpeers_sites node -e '
  require("node:http").get({ port: 3000, path: "/a/big.bin", headers: { host: "docs.moved-org.test" } }, (r) => r.pipe(process.stdout))' |
  cmp - "$T/sites/docs.example.org/a/big.bin" || fail "a large file differs"
[ "$(echo "select name from website" | sql)" = Drill ] || fail "the statistics lost their site"
login || fail "the statistics' account does not open"
i=0
until (cd "$T/new/backup" && docker compose exec -T backup backup list 2>/dev/null) | grep -q ' config '; do
  i=$((i + 1)); [ "$i" -lt 90 ] || fail "the new server makes no backup"; sleep 1
done
ok "same relay identity, sites under the new names, statistics and account kept, and a backup of its own"

# ── 4. Never over a server that holds something ──
if restore >"$T/out" 2>&1; then fail "a second restore replaced a running server"; fi
grep -q "Nothing was changed" "$T/out" || { cat "$T/out"; fail "the refusal is not explained"; }
[ "$(peer_id)" = "$identity" ] || fail "the refused restore touched the relay"
ok "a restore over existing data is refused"

# ── 5. CI can still deploy, and --force replaces a wrong identity ──
su "$WHO" -s /bin/sh -c "$T/new/bin/deploy.sh status" >"$T/out" 2>&1 || { cat "$T/out"; fail "the deploy user cannot deploy after a restore"; }
sed 's/^RESTIC_PASSWORD=.*/RESTIC_PASSWORD=wrong/' "$T/old-backup.env" >"$T/wrong.env"
if deploy/server/restore.sh --from "$T/wrong.env" --commit "$SHA" --path "$T/new" --llm-path "$T/new-llm" --force >"$T/out" 2>&1; then
  fail "restored with a wrong password"
fi
grep -q "Nothing was changed" "$T/out" || { cat "$T/out"; fail "a backup that does not open is not explained"; }
[ "$(docker inspect -f '{{.State.Running}}' httpeers_relay httpeers_caddy | sort -u)" = true ] || fail "a backup that does not open stopped the server"
(cd "$T/new" && docker compose rm -sf relay >/dev/null 2>&1)
docker run --rm -v httpeers_relay_key:/k --entrypoint find "$IMAGE" /k -mindepth 1 -delete
deploy/server/bootstrap.sh --user "$WHO" --path "$T/new" --llm-path "$T/new-llm" --no-firewall --new-relay-key >/dev/null
(cd "$T/new" && docker compose up -d relay >/dev/null 2>&1)
i=0
until [ -n "$(peer_id)" ]; do i=$((i + 1)); [ "$i" -lt 30 ] || fail "no relay"; sleep 1; done
[ "$(peer_id)" != "$identity" ] || fail "the relay was not given another identity"
restore --force >"$T/out" 2>&1 || { cat "$T/out"; fail "restore --force"; }
[ "$(peer_id)" = "$identity" ] || fail "--force did not bring the identity back"
page one.mesh.moved.test | grep -q "200 .*first site" || fail "the site is gone after --force"
echo S3_ENDPOINT=http://rustfs:9000 >>"$T/new/.env"
restore --force >"$T/out" 2>&1 || { cat "$T/out"; fail "restore --force, the sites in another service"; }
grep -q "were left as they are" "$T/out" || fail "--force replaced the sites in another S3 service"
ok "the deploy user still deploys; a wrong password changes nothing; --force replaces a wrong identity"
echo "DRILL OK"

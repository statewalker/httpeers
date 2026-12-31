import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  caddyfile,
  dnsConfig,
  dnsNames,
  envLine,
  githubVariables,
  readEnvironment,
  SECRETS,
  stackSettings,
} from "./environment.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const text = (name) => readFileSync(path.join(here, name), "utf8");
const production = readEnvironment(text("production.json"));
const example = readEnvironment(text("example.json"));
const changed = (edit) => {
  const raw = JSON.parse(text("production.json"));
  edit(raw);
  return JSON.stringify(raw);
};
/** A value for every secret, each with characters compose would expand unquoted. */
const secrets = Object.fromEntries(
  ["GANDI_BEARER_TOKEN", "GANDI_CELLB_BEARER_TOKEN"]
    .concat(Object.values(SECRETS).flatMap((s) => [...s.required, ...s.optional]))
    .map((name) => [name, `$2y$ ${name}`]),
);
const everything = (env) =>
  [
    caddyfile(env),
    ...Object.values(stackSettings(env, secrets).files),
    dnsNames(env).join("\n"),
  ].join("\n");
const cli = (...args) =>
  spawnSync(process.execPath, [path.join(here, "env.mjs"), ...args], { encoding: "utf8" });

test("deploy/Caddyfile is the one production.json generates", () => {
  const run = cli("caddyfile", "--check");
  assert.equal(run.status, 0, run.stderr);
});

test("an environment under other names holds none of ours", () => {
  const out = everything(example);
  for (const name of Object.values(production.domains)) {
    assert.ok(!out.includes(name), `${name} is left in the example's files`);
  }
});

test("changing one domain changes it everywhere it is generated", () => {
  for (const [key, name] of Object.entries(production.domains)) {
    assert.ok(everything(production).includes(name), name);
    const env = readEnvironment(changed((raw) => (raw.domains[key] = "renamed.test")));
    env.repositories = []; // GitHub's names, one of which is also a domain
    // `statewalker.com` is not left inside a longer name either.
    assert.ok(!everything(env).includes(name), `${name} is still there`);
  }
});

test("GitHub variables send the sites to the environment, under its names", () => {
  assert.deepEqual(githubVariables(production, production), {
    SITES_S3_ENDPOINT: "https://s3.httpeers.net",
    SITES_S3_BUCKET: "sites",
  });
  const vars = githubVariables(example, production);
  assert.equal(vars.SITES_S3_ENDPOINT, "https://s3.mesh.example.net");
  assert.equal(JSON.parse(vars.SITES_DOMAINS)["statewalker.com"], "example.com");
  assert.equal(JSON.parse(vars.SITES_DOMAINS)["httpeers.net"], "mesh.example.net");
});

test("the sites can be in another S3 service, by the file alone", () => {
  const elsewhere = changed((raw) => {
    raw.storage = { bucket: "pages", endpoint: "https://s3.eu.example.org", region: "eu-1" };
    delete raw.services.storage;
  });
  const env = readEnvironment(elsewhere);
  assert.match(
    stackSettings(env, secrets).files.edge,
    /^S3_ENDPOINT=https:\/\/s3\.eu\.example\.org\nS3_REGION=eu-1$/m,
  );
  assert.ok(!caddyfile(env).includes("rustfs"));
  assert.ok(!dnsNames(env).includes("s3.httpeers.net"));
  const vars = githubVariables(env, production);
  assert.equal(vars.SITES_S3_ENDPOINT, "https://s3.eu.example.org");
  assert.equal(vars.SITES_S3_REGION, "eu-1");
  // The compose file hands both to the sites server.
  const compose = text("../docker-compose.yml");
  assert.match(compose, /^ +S3_ENDPOINT: \$\{S3_ENDPOINT:-http:\/\/rustfs:9000\}$/m);
  assert.match(compose, /^ +S3_REGION: \$\{S3_REGION:-us-east-1\}$/m);
});

test("the names a server needs in the DNS include the wildcards, STUN and the redirects", () => {
  const names = dnsNames(production);
  for (const name of ["*.httpeers.net", "*.p.httpeers.net", "stun.httpeers.net"]) {
    assert.ok(names.includes(name), name);
  }
  assert.ok(names.includes("blog.statewalker.com"));
});

test("a mistake in the file is named", () => {
  const cases = [
    [(r) => (r.domains.main = "not a host"), /domains\.main: not a host name/],
    [(r) => r.sites.push("x.${nowhere}"), /\$\{nowhere\}: no such name/],
    [(r) => r.sites.push("${cellb}"), /cellb\.dev is used twice/],
    [(r) => r.repositories.push("https://x.test/a b"), /repositories: not one/],
    [(r) => (r.storage.endpoint = "https://s3.test"), /services\.storage: not with/],
    [(r) => (r.storage.endpoint = "s3.test"), /storage\.endpoint: not/],
    [(r) => delete r.services.stats, /services\.stats/],
    [(r) => (r.redirects[0].to = "https://x.test } import evil"), /not an address/],
    [(r) => (r.wildcards = r.wildcards.slice(1)), /p\.httpeers\.net: under no wildcard/],
    [(r) => delete r.paths, /paths\.edge/],
  ];
  for (const [edit, message] of cases) assert.throws(() => readEnvironment(changed(edit)), message);
});

test("a missing secret is named, and its value is never printed", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "env-"));
  const file = path.join(dir, "secrets");
  const out = path.join(dir, "out");
  const save = (values) =>
    writeFileSync(
      file,
      Object.entries(values)
        .map(([k, v]) => `${k}='${v}'\n`)
        .join(""),
    );

  save({ ...secrets, RESTIC_PASSWORD: "" });
  const missing = cli("write", path.join(here, "example.json"), "--secrets", file, "--out", out);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /backup: RESTIC_PASSWORD/);
  assert.throws(() => statSync(out), "nothing is written while one is missing");

  save(secrets);
  const written = cli("write", path.join(here, "example.json"), "--secrets", file, "--out", out);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(statSync(path.join(out, "edge.env")).mode & 0o777, 0o600);

  save({ ...secrets, S3_SECRET_ACCESS_KEY: "another", BACKUP_PING_URL: "", SITES_CACHE_TTL_MS: 1 });
  writeFileSync(
    path.join(out, "umami.env"),
    `${readFileSync(path.join(out, "umami.env"))}EXTRA=1\n`,
  );
  const plan = cli("plan", path.join(here, "example.json"), "--secrets", file, "--out", out);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /changed +edge\.env\n +S3_SECRET_ACCESS_KEY\n/);
  assert.match(plan.stdout, /unchanged +Caddyfile/);
  assert.match(plan.stdout, /EXTRA would be REMOVED/);
  assert.match(plan.stdout, /without a value: backup: BACKUP_PING_URL/);
  assert.match(plan.stdout, /NOT WRITTEN, no stack knows them: SITES_CACHE_TTL_MS/);
  for (const run of [missing, written, plan]) {
    assert.doesNotMatch(run.stdout + run.stderr, /\$2y\$|another/);
  }
});

test("two zones may share one DNS token", () => {
  const env = readEnvironment(changed((r) => (r.wildcards[1].token = r.wildcards[0].token)));
  assert.equal(caddyfile(env).match(/^\(dns_gandi_bearer_token\)/gm).length, 1);
  assert.match(stackSettings(env, secrets).files.edge, /^GANDI_CELLB_BEARER_TOKEN=unused$/m);
});

test("each environment's backups carry its own name", () => {
  assert.match(stackSettings(production, secrets).files.backup, /^BACKUP_HOST=production$/m);
  assert.match(stackSettings(example, secrets).files.backup, /^BACKUP_HOST=example$/m);
  assert.match(
    stackSettings(example, secrets).files.backup,
    /^BACKUP_REPOS=https:\/\/github\.com\/example\/site$/m,
  );
});

test("a value compose would expand is quoted; one it cannot hold is refused", () => {
  assert.equal(envLine("A", "$2y$05$x"), "A='$2y$05$x'");
  assert.equal(envLine("A", "/dns4/a/tcp/443"), "A=/dns4/a/tcp/443");
  assert.throws(() => envLine("A", "it's"));
  assert.throws(() => envLine("A", "a\nB=1"));
});

test("a commit carries a Caddyfile per environment, and each server names its own", () => {
  const out = path.join(mkdtempSync(path.join(tmpdir(), "caddyfiles-")), "out");
  const run = cli("caddyfiles", "--out", out);
  assert.equal(run.status, 0, run.stderr);
  for (const env of [production, example]) {
    assert.equal(readFileSync(path.join(out, env.name, "Caddyfile"), "utf8"), caddyfile(env));
    const { edge } = stackSettings(env, secrets).files;
    assert.match(edge, new RegExp(`^ENVIRONMENT=${env.name}$`, "m"));
  }
});

test("the DNS configuration holds our names only, each in its zone, and purges nothing", () => {
  const js = dnsConfig(example, "192.0.2.1");
  const zones = js.split(/^D\(/m).slice(1);
  assert.equal(zones.length, example.zones.length);
  for (const zone of zones) assert.match(zone, /NO_PURGE/);
  assert.equal(js.match(/^ {2}A\(/gm).length, dnsNames(example).length);
  assert.doesNotMatch(js, /MX|TXT|CNAME|(?<!NO_)PURGE/);
  const cloudflare = zones.filter((z) => z.includes("CLOUDFLARE"));
  assert.ok(cloudflare.length > 0);
  for (const zone of cloudflare) assert.match(zone, /CF_PROXY_DEFAULT_OFF/);
  for (const bad of [undefined, "", "2001:db8::1", '1.2.3.4"', "example.net"]) {
    assert.throws(() => dnsConfig(example, bad), /not an IPv4 address/);
  }
});

test("a name in no zone, or a DNS service we cannot change, is refused", () => {
  assert.throws(() => readEnvironment(changed((r) => r.zones.pop())), /in none of the "zones"/);
  assert.throws(
    () => readEnvironment(changed((r) => (r.zones[0].dns = "elsewhere"))),
    /"dns" is one of gandi, cloudflare/,
  );
});

test("an application has its address and the zone of its pages, on its own container", () => {
  const out = caddyfile(production);
  const block = (name) => out.slice(out.indexOf(`\n${name} {`)).split("\n}\n")[0];
  assert.match(block("kitchen.cellb.dev"), /reverse_proxy kitchen-sink:8080/);
  assert.match(block("*.s.kitchen.cellb.dev"), /reverse_proxy kitchen-sink:8080/);
  // only a DNS token issues the wildcard
  assert.match(block("*.s.kitchen.cellb.dev"), /import dns_gandi_cellb_bearer_token/);
  for (const name of ["kitchen.cellb.dev", "*.s.kitchen.cellb.dev"])
    assert.ok(dnsNames(production).includes(name), name);
  for (const [edit, said] of [
    [(a) => (a.service = "http://elsewhere"), /"service" is a container's name and port/],
    [(a) => (a.pages = "pages.elsewhere.test"), /under no wildcard zone/],
    [(a) => delete a.pages, /not a host name/],
  ])
    assert.throws(() => readEnvironment(changed((r) => edit(r.apps[0]))), said);
});

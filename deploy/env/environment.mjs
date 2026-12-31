/**
 * An environment: every domain name and public setting of one deployment, in one JSON file, and
 * what is generated from it. Pure functions; env.mjs is the command.
 *
 * A name is written once, under `domains`, and used elsewhere as `${key}`: renaming a deployment
 * is changing those lines. Secrets are never in the file: `SECRETS` says which are needed.
 */

import { isIPv4 } from "node:net";

const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
/** The DNS tokens docker-compose.yml hands to Caddy. */
const TOKENS = ["GANDI_BEARER_TOKEN", "GANDI_CELLB_BEARER_TOKEN"];

/** Where a zone's records can be changed from here: a name in DNS_CREDENTIALS. */
const DNS_SERVICES = ["gandi", "cloudflare"];

/** The secrets of each stack: `required` must have a value, `optional` are written when given. */
export const SECRETS = {
  edge: {
    required: ["S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"],
    optional: ["RELAY_KEY"],
  },
  umami: { required: ["UMAMI_DB_PASSWORD", "UMAMI_APP_SECRET"], optional: [] },
  llm: {
    required: [
      "LITELLM_MASTER_KEY",
      "LITELLM_SALT_KEY",
      "POSTGRES_PASSWORD",
      "UI_USERNAME",
      "UI_PASSWORD",
      "ADMIN_USER",
      "ADMIN_PASSWORD",
      "ADMIN_HTPASSWD",
      "HUB_DOOR_SECRET",
      "OPENROUTER_API_KEY",
    ],
    optional: [],
  },
  backup: {
    required: [
      "RESTIC_REPOSITORY",
      "RESTIC_PASSWORD",
      "AWS_ACCESS_KEY_ID",
      "AWS_SECRET_ACCESS_KEY",
    ],
    optional: ["AWS_DEFAULT_REGION", "BACKUP_PING_URL", "BACKUP_REPOS_TOKEN"],
  },
};

/** Reads an environment: names filled in, every host checked. Throws one error naming each problem. */
export function readEnvironment(text) {
  const raw = JSON.parse(text);
  const problems = [];
  const domains = raw.domains ?? {};
  const fill = (value) => {
    if (typeof value === "string") {
      return value.replace(/\$\{(\w+)\}/g, (whole, key) => {
        if (Object.hasOwn(domains, key)) return domains[key];
        problems.push(`${whole}: no such name under "domains"`);
        return whole;
      });
    }
    if (Array.isArray(value)) return value.map(fill);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
    }
    return value;
  };
  const env = {
    sessions: [],
    wildcards: [],
    sites: [],
    apps: [],
    redirects: [],
    zones: [],
    repositories: [],
    ...fill(raw),
    domains,
  };

  const host = (name, where) => {
    if (typeof name !== "string" || !HOST.test(name)) {
      problems.push(`${where}: not a host name: ${name}`);
    }
  };
  for (const [key, name] of Object.entries(domains)) host(name, `domains.${key}`);
  // Our own storage has a host here; another service has an address of its own.
  const own = env.storage?.endpoint ? [] : ["storage"];
  if (own.length === 0 && env.services?.storage)
    problems.push("services.storage: not with storage.endpoint, which is another service");
  for (const key of ["relay", ...own, "stun", "stats", "chat"]) {
    host(env.services?.[key], `services.${key}`);
  }
  for (const s of env.sessions) {
    host(s.zone, "sessions");
    if (!s.framedBy?.length) problems.push(`sessions ${s.zone}: "framedBy" is empty`);
    for (const name of s.framedBy ?? []) host(name, `sessions ${s.zone} framedBy`);
  }
  for (const w of env.wildcards) {
    host(w.zone, "wildcards");
    if (!TOKENS.includes(w.token)) {
      problems.push(`wildcards ${w.zone}: "token" is one of ${TOKENS.join(", ")}`);
    }
    if (!["dns", "http"].includes(w.exactNames)) {
      problems.push(`wildcards ${w.zone}: "exactNames" is "dns" or "http"`);
    }
  }
  for (const name of env.sites) host(name, "sites");
  for (const a of env.apps) {
    host(a.name, "apps");
    host(a.pages, `apps ${a.name} pages`);
    if (!/^[a-z0-9][a-z0-9-]*:\d+$/.test(a.service ?? ""))
      problems.push(`apps ${a.name}: "service" is a container's name and port, not ${a.service}`);
    if (!wildcardOf(env, a.pages ?? "")) problems.push(`apps ${a.pages}: under no wildcard zone`);
  }
  for (const r of env.redirects) {
    for (const name of r.from ?? []) host(name, "redirects");
    for (const { to } of [r, ...(r.paths ?? [])]) {
      // It is written into the Caddyfile: one word, one absolute address.
      if (!/^https:\/\/[^\s"`]+$/.test(to ?? "")) problems.push(`redirects: not an address: ${to}`);
    }
    for (const p of r.paths ?? []) {
      if (!/^\S+$/.test(p.path ?? p.regexp ?? ""))
        problems.push(`redirects: not a path: ${p.path}`);
    }
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(env.name ?? ""))
    problems.push("name: lowercase, digits, hyphens");
  for (const key of ["edge", "llm"]) {
    if (!/^\/[\w./-]+$/.test(env.paths?.[key] ?? "")) problems.push(`paths.${key}: not a folder`);
  }
  if (!/^[^\s@]+@[^\s@]+$/.test(env.acmeEmail ?? "")) problems.push("acmeEmail: not an address");
  if (!/^[a-z0-9][a-z0-9.-]+$/.test(env.storage?.bucket ?? "")) problems.push("storage.bucket");
  if (!/^(https?:\/\/[\w.-]+(:\d+)?)?$/.test(env.storage?.endpoint ?? ""))
    problems.push("storage.endpoint: not https://<host>");
  if (!/^[\w-]*$/.test(env.storage?.region ?? "")) problems.push("storage.region");

  for (const url of env.repositories) {
    if (!/^https:\/\/[\w.-]+(\/[\w.-]+)+$/.test(url))
      problems.push(`repositories: not one: ${url}`);
  }
  for (const z of env.zones) {
    host(z.name, "zones");
    if (!DNS_SERVICES.includes(z.dns)) {
      problems.push(`zones ${z.name}: "dns" is one of ${DNS_SERVICES.join(", ")}`);
    }
    if (!Number.isInteger(z.ttl) || z.ttl < 1) problems.push(`zones ${z.name}: "ttl" in seconds`);
  }
  for (const name of dnsNames(env)) {
    if (name && !zoneOf(env, name)) problems.push(`${name}: in none of the "zones"`);
  }

  const seen = new Set();
  for (const name of blockNames(env)) {
    if (seen.has(name)) problems.push(`${name} is used twice`);
    seen.add(name);
  }
  // A session zone's certificate is a wildcard, which only a DNS token can issue.
  for (const s of env.sessions) {
    if (!wildcardOf(env, s.zone)) problems.push(`sessions ${s.zone}: under no wildcard zone`);
  }
  if (problems.length > 0)
    throw new Error(`the environment is not valid:\n  ${problems.join("\n  ")}`);
  return env;
}

/** Every name with a block of its own in the Caddyfile. */
function blockNames(env) {
  return [
    env.services?.relay,
    ...(env.storage?.endpoint ? [] : [env.services?.storage]),
    env.services?.stats,
    ...env.sessions.map((s) => `*.${s.zone}`),
    ...env.sites,
    ...env.apps.flatMap((a) => [a.name, `*.${a.pages}`]),
    ...env.redirects.flatMap((r) => r.from ?? []),
    ...env.wildcards.map((w) => `*.${w.zone}`),
  ];
}

const within = (name, zone) => name === zone || name.endsWith(`.${zone}`);
const wildcardOf = (env, name) => env.wildcards.find((w) => within(name, w.zone));

/** The zone that holds a name: the longest, when one is inside another. */
const zoneOf = (env, name) =>
  env.zones.filter((z) => within(name, z.name)).sort((a, b) => b.name.length - a.name.length)[0];

/** The names that must resolve to the server, as Caddy, the relay and STUN need them. */
export function dnsNames(env) {
  return [...new Set([...blockNames(env), env.services?.stun, env.services?.chat])].sort();
}

/**
 * DNSControl's dnsconfig.js: an A record to the server for each of our names, and nothing else.
 * NO_PURGE leaves every other record of a zone alone (mail, verifications, names that lead
 * elsewhere), and the 0 leaves the zone's name servers alone.
 */
export function dnsConfig(env, address) {
  if (!isIPv4(address ?? "")) throw new Error(`not an IPv4 address: ${address}`);
  const used = env.zones.filter((z) => dnsNames(env).some((n) => zoneOf(env, n) === z));
  const js = JSON.stringify;
  const out = [
    `// GENERATED from deploy/env/${env.name}.json by deploy/env/env.mjs.`,
    'var REG_NONE = NewRegistrar("none");',
    ...[...new Set(used.map((z) => z.dns))].map(
      (dns) => `var ${dns.toUpperCase()} = NewDnsProvider(${js(dns)});`,
    ),
  ];
  for (const zone of used) {
    out.push(
      "",
      `D(${js(zone.name)}, REG_NONE, DnsProvider(${zone.dns.toUpperCase()}, 0), NO_PURGE,`,
      // Behind Cloudflare's proxy, the HTTP-01 challenge would not reach Caddy.
      ...(zone.dns === "cloudflare" ? ["  CF_PROXY_DEFAULT_OFF,"] : []),
      `  DefaultTTL(${zone.ttl}),`,
      dnsNames(env)
        .filter((name) => zoneOf(env, name) === zone)
        .map((name) => name.slice(0, -zone.name.length - 1) || "@")
        .map((label) => `  A(${js(label)}, ${js(address)})`)
        .join(",\n"),
      ");",
    );
  }
  return `${out.join("\n")}\n`;
}

/** DNSControl's creds.json: it reads the tokens from its environment. */
export const DNS_CREDENTIALS = {
  none: { TYPE: "NONE" },
  gandi: { TYPE: "GANDI_V5", token: "$GANDI_DNS_TOKEN" },
  cloudflare: { TYPE: "CLOUDFLAREAPI", apitoken: "$CLOUDFLARE_DNS_TOKEN" },
};

const block = (names, lines) =>
  `${[].concat(names).join(", ")} {\n${lines.map((l) => (l ? `\t${l}` : "")).join("\n")}\n}\n`;

/** The whole Caddyfile. Why each part is as it is: README.md, "The Caddyfile". */
export function caddyfile(env) {
  const snippet = (w) => `dns_${w.token.toLowerCase()}`;
  // DNS-01 for the wildcards and, where the zone asks for it, the exact names under them; every
  // other name gets its certificate over HTTP-01, by itself.
  const tls = (name) => {
    const w = wildcardOf(env, name.replace(/^\*\./, ""));
    return w && (name.startsWith("*.") || w.exactNames === "dns")
      ? [`import ${snippet(w)}`, ""]
      : [];
  };
  const out = [
    `# GENERATED from deploy/env/${env.name}.json by deploy/env/env.mjs. Edit that file, not this one.`,
    "# Why each part is as it is: deploy/env/README.md.",
    block([], ["email {$ACME_EMAIL}"]).trimStart(),
  ];
  // Two zones may share a token, but Caddy refuses a snippet defined twice.
  for (const w of new Map(env.wildcards.map((w) => [w.token, w])).values()) {
    out.push(
      block(`(${snippet(w)})`, [
        "tls {",
        `\tdns gandi {$${w.token}}`,
        "\tpropagation_delay 2m",
        "\tpropagation_timeout 10m",
        "\tresolvers 1.1.1.1 8.8.8.8",
        "}",
      ]),
    );
  }
  out.push(
    block(env.services.relay, [
      ...tls(env.services.relay),
      "handle /.well-known/httpeers-relay.json {",
      "\troot * /srv/bootstrap",
      "\tfile_server",
      '\theader Content-Type "application/json"',
      '\theader Cache-Control "public, max-age=300"',
      '\theader Access-Control-Allow-Origin "*"',
      "}",
      "handle {",
      "\treverse_proxy relay:9090",
      "}",
    ]),
    ...(env.storage.endpoint
      ? []
      : [block(env.services.storage, [...tls(env.services.storage), "reverse_proxy rustfs:9000"])]),
    block(env.services.stats, [...tls(env.services.stats), "reverse_proxy umami:3000"]),
  );
  for (const s of env.sessions) {
    const ancestors = s.framedBy.flatMap((name) => [`https://${name}`, `https://*.${name}`]);
    out.push(
      block(`*.${s.zone}`, [
        ...tls(`*.${s.zone}`),
        `header Content-Security-Policy "frame-ancestors 'self' ${ancestors.join(" ")}"`,
        "",
        "reverse_proxy sites:3000 {",
        `\theader_up Host ${s.zone}`,
        "}",
      ]),
    );
  }
  for (const name of env.sites) out.push(block(name, [...tls(name), "reverse_proxy sites:3000"]));
  // An application answers for its own name, and for a name of its own for each page people make
  // in it: code of theirs, on an origin that is not the application's.
  for (const a of env.apps) {
    out.push(
      block(a.name, [
        ...tls(a.name),
        "encode gzip",
        "request_body {",
        "\tmax_size 100MB",
        "}",
        `reverse_proxy ${a.service}`,
      ]),
      block(`*.${a.pages}`, [...tls(`*.${a.pages}`), `reverse_proxy ${a.service}`]),
    );
  }
  for (const r of env.redirects) {
    // One block per kind of certificate: names in one block share it.
    const groups = Map.groupBy(r.from, (name) => tls(name).join());
    for (const names of groups.values()) out.push(block(names, [...tls(names[0]), ...redirect(r)]));
  }
  for (const w of env.wildcards) {
    out.push(block(`*.${w.zone}`, [...tls(`*.${w.zone}`), "reverse_proxy sites:3000"]));
  }
  return out.join("\n");
}

function redirect({ paths = [], to }) {
  if (paths.length === 0) return [`redir ${to} permanent`];
  const matchers = [];
  // `route` keeps the written order: the first that matches answers.
  const rules = paths.map((p, i) => {
    if (p.path) return `\tredir ${p.path} ${p.to} permanent`;
    matchers.push(`@r${i} path_regexp r${i} ${p.regexp}`);
    return `\tredir @r${i} ${p.to.replace(/\{re\.(\d+)\}/g, `{re.r${i}.$1}`)} permanent`;
  });
  return [...matchers, "route {", ...rules, `\tredir ${to} permanent`, "}"];
}

/** One .env line. Quoted when needed: compose expands `$` in a bare or double-quoted value. */
export function envLine(name, value) {
  if (/[\r\n']/.test(value)) throw new Error(`${name}: a quote or a line break cannot be written`);
  return /^[A-Za-z0-9_@%+=:,./-]*$/.test(value) ? `${name}=${value}` : `${name}='${value}'`;
}

/**
 * The .env of each stack. `secrets` is a record of values. Names are returned with it, never a
 * value: the `missing` ones, the optional ones `without` a value, and those no stack knows, `unused`.
 */
export function stackSettings(env, secrets) {
  const used = env.wildcards.map((w) => w.token);
  const publicSettings = {
    edge: {
      // Which Caddyfile `deploy.sh deploy edge` takes from the commit (deploy/server).
      ENVIRONMENT: env.name,
      ACME_EMAIL: env.acmeEmail,
      RELAY_ANNOUNCE_ADDRS: `/dns4/${env.services.relay}/tcp/443/tls/ws`,
      S3_BUCKET: env.storage.bucket,
      ...(env.storage.endpoint ? { S3_ENDPOINT: env.storage.endpoint } : {}),
      ...(env.storage.region ? { S3_REGION: env.storage.region } : {}),
      // The compose file refuses to start without both.
      ...Object.fromEntries(TOKENS.filter((t) => !used.includes(t)).map((t) => [t, "unused"])),
    },
    umami: {},
    llm: {
      COMPOSE_PROJECT_NAME: "httpeers-llm",
      COMPOSE_FILE: "compose.yml:compose.server.yml:compose.release.yml",
      APPLIANCE_DATA_DIR: `${env.paths.llm}/data`,
      HUB_JOIN_PAGE_URL: `https://${env.services.chat}/mesh.html`,
    },
    backup: {
      // The name its snapshots carry: two servers under one name would replace each other's.
      BACKUP_HOST: env.name,
      BACKUP_EDGE_DIR: env.paths.edge,
      BACKUP_UMAMI_DIR: `${env.paths.edge}/umami`,
      BACKUP_LLM_DIR: env.paths.llm,
      BACKUP_REPOS: env.repositories.join(" "),
    },
  };
  const files = {};
  const missing = [];
  const without = [];
  const known = new Set(TOKENS);
  for (const [stack, { required, optional }] of Object.entries(SECRETS)) {
    const needed = stack === "edge" ? [...used, ...required] : required;
    const lines = Object.entries(publicSettings[stack]).map(([k, v]) => envLine(k, v));
    for (const name of [...new Set([...needed, ...optional])]) {
      known.add(name);
      if (secrets[name]) lines.push(envLine(name, secrets[name]));
      else if (needed.includes(name)) missing.push(`${stack}: ${name}`);
      else without.push(`${stack}: ${name}`);
    }
    files[stack] = `${lines.join("\n")}\n`;
  }
  const unused = Object.keys(secrets).filter((name) => !known.has(name));
  return { files, missing, without, unused };
}

/**
 * The GitHub variables that send every site to this environment (statewalker-ci's README, "Where
 * sites are published"). `base` is the environment whose names the projects' workflows hold.
 */
export function githubVariables(env, base) {
  const renamed = Object.entries(base.domains).filter(
    ([key, name]) => env.domains[key] && env.domains[key] !== name,
  );
  return {
    SITES_S3_ENDPOINT: env.storage.endpoint ?? `https://${env.services.storage}`,
    SITES_S3_BUCKET: env.storage.bucket,
    ...(env.storage.region ? { SITES_S3_REGION: env.storage.region } : {}),
    ...(renamed.length > 0
      ? {
          SITES_DOMAINS: JSON.stringify(
            Object.fromEntries(renamed.map(([key, name]) => [name, env.domains[key]])),
          ),
        }
      : {}),
  };
}

/** A .env-style secrets file as a record. */
export function parseSecrets(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

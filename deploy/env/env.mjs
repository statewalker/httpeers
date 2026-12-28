#!/usr/bin/env node
/**
 * Generates a deployment's configuration from its environment file (environment.mjs).
 *
 *   node deploy/env/env.mjs caddyfile [--write|--check]
 *       deploy/Caddyfile from production.json: print it, write it, or fail when it is out of date
 *   node deploy/env/env.mjs caddyfiles --out <folder>
 *       <name>/Caddyfile for every environment file beside this script (deploy/server/Dockerfile)
 *   node deploy/env/env.mjs plan  <environment.json> --secrets <file> --out <folder>
 *       what `write` would change in the folder; values of secrets are never printed
 *   node deploy/env/env.mjs write <environment.json> --secrets <file> --out <folder>
 *       every generated file into the folder: Caddyfile, edge.env, umami.env, llm.env,
 *       backup.env, github-variables.json, dns-names.txt
 *   node deploy/env/env.mjs dns   <environment.json> --address <server's IPv4> --out <folder>
 *       dnsconfig.js and creds.json for DNSControl; dns.sh runs it with them
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  caddyfile,
  DNS_CREDENTIALS,
  dnsConfig,
  dnsNames,
  githubVariables,
  parseSecrets,
  readEnvironment,
  stackSettings,
} from "./environment.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (file) => readFileSync(file, "utf8");
const load = (file) => {
  try {
    return readEnvironment(read(file));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
};
const usage = () =>
  read(fileURLToPath(import.meta.url))
    .split("\n")
    .slice(1, 16)
    .map((l) => l.replace(/^ ?\/?\*+\/? ?/, ""))
    .join("\n");

function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      write: { type: "boolean" },
      check: { type: "boolean" },
      secrets: { type: "string" },
      out: { type: "string" },
      address: { type: "string" },
    },
  });
  const [command, file] = positionals;
  const production = path.join(here, "production.json");

  if (command === "caddyfile") {
    const target = path.join(here, "..", "Caddyfile");
    const text = caddyfile(load(production));
    if (values.write) writeFileSync(target, text);
    else if (values.check) {
      if (read(target) !== text) {
        throw new Error(
          "deploy/Caddyfile is out of date: node deploy/env/env.mjs caddyfile --write",
        );
      }
    } else process.stdout.write(text);
    return;
  }
  if (command === "caddyfiles" && values.out) {
    for (const file of readdirSync(here).filter((f) => f.endsWith(".json"))) {
      const env = load(path.join(here, file));
      const target = path.join(values.out, env.name, "Caddyfile");
      if (existsSync(target)) throw new Error(`two environments are named ${env.name}`);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, caddyfile(env));
    }
    return;
  }
  if (command === "dns" && file && values.out) {
    const config = dnsConfig(load(file), values.address);
    mkdirSync(values.out, { recursive: true });
    writeFileSync(path.join(values.out, "dnsconfig.js"), config);
    writeFileSync(
      path.join(values.out, "creds.json"),
      `${JSON.stringify(DNS_CREDENTIALS, null, 2)}\n`,
    );
    return;
  }
  if (!["plan", "write"].includes(command) || !file || !values.out || !values.secrets) {
    throw new Error(usage());
  }

  const env = load(file);
  const { files, missing, without, unused } = stackSettings(
    env,
    parseSecrets(read(values.secrets)),
  );
  const generated = {
    Caddyfile: caddyfile(env),
    ...Object.fromEntries(Object.entries(files).map(([stack, text]) => [`${stack}.env`, text])),
    "github-variables.json": `${JSON.stringify(githubVariables(env, load(production)), null, 2)}\n`,
    "dns-names.txt": `${dnsNames(env).join("\n")}\n`,
  };
  for (const [name, text] of Object.entries(generated)) {
    const target = path.join(values.out, name);
    const before = existsSync(target) ? read(target) : undefined;
    console.log(
      `${before === undefined ? "new      " : before === text ? "unchanged" : "changed  "} ${name}`,
    );
    if (name.endsWith(".env")) {
      const old = parseSecrets(before ?? "");
      for (const [key, value] of Object.entries(parseSecrets(text))) {
        if (old[key] !== value) console.log(`            ${key}`);
        delete old[key];
      }
      for (const key of Object.keys(old)) console.log(`            ${key} would be REMOVED`);
    }
  }
  if (without.length > 0) console.log(`optional, without a value: ${without.join(", ")}`);
  if (unused.length > 0) {
    console.log(`in ${values.secrets} but NOT WRITTEN, no stack knows them: ${unused.join(", ")}`);
  }
  if (missing.length > 0) {
    throw new Error(`no value in ${values.secrets} for:\n  ${missing.join("\n  ")}`);
  }
  if (command === "write") {
    mkdirSync(values.out, { recursive: true, mode: 0o700 });
    for (const [name, text] of Object.entries(generated)) {
      const target = path.join(values.out, name);
      const mode = name.endsWith(".env") ? 0o600 : 0o644;
      writeFileSync(target, text, { mode });
      chmodSync(target, mode);
    }
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

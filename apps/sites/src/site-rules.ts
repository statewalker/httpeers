/**
 * A site's `_headers` and `_redirects` files, in the format Cloudflare (Workers static assets,
 * Pages) and Netlify read. The build emits them; the host only applies them.
 *
 * Pure apart from `readSiteRules`: parsing and matching take strings and return values, so the
 * rules are table-tested without storage.
 */
import type { FilesApi } from "@statewalker/webrun-files";
import { statFile } from "./lookup.js";
import { HEADERS_FILE, REDIRECTS_FILE } from "./resolve.js";
import { readAllText } from "./site-config.js";

/** Cloudflare's limits for `_headers`: a file over them is ignored as a whole. */
export const MAX_HEADER_RULES = 100;
export const MAX_HEADER_LINE = 2_000;
/** Cloudflare's limits for `_redirects`: 2,000 static plus 100 dynamic rules, 1,000 characters a line. */
export const MAX_STATIC_REDIRECTS = 2_000;
export const MAX_DYNAMIC_REDIRECTS = 100;
export const MAX_REDIRECT_LINE = 1_000;

/**
 * Headers `sites` itself must control: they describe the body it sends (its length, encoding,
 * range and validator). A file can neither set nor remove them.
 */
const PROTECTED_HEADERS = new Set(["content-length", "content-encoding", "content-range", "etag"]);

/**
 * A compiled URL pattern: `*` is a splat (any characters, `/` included), `:name` one path
 * segment. A pattern starting with `https://` or `http://` matches the host too; the scheme is
 * not compared, since TLS ends at Caddy and the app always sees `http`.
 */
interface Pattern {
  regex: RegExp;
  names: string[];
  absolute: boolean;
}

function compilePattern(source: string): Pattern | undefined {
  const absolute = /^https?:\/\//i.test(source);
  const body = absolute ? source.replace(/^https?:/i, "") : source;
  if (!body.startsWith("/")) return undefined;
  const names: string[] = [];
  let regex = "";
  let i = 0;
  while (i < body.length) {
    const ch = body[i];
    if (ch === "*") {
      if (names.includes("splat")) return undefined;
      names.push("splat");
      regex += "(.*)";
      i++;
    } else if (ch === ":" && /[A-Za-z_]/.test(body[i + 1] ?? "")) {
      const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(body.slice(i + 1))?.[0] ?? "";
      if (names.includes(name)) return undefined;
      names.push(name);
      regex += absolute && !body.slice(0, i).includes("/", 2) ? "([^/.]+)" : "([^/]+)";
      i += 1 + name.length;
    } else {
      regex += ch.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      i++;
    }
  }
  return { regex: new RegExp(`^${regex}$`, absolute ? "i" : ""), names, absolute };
}

/** The placeholders `pattern` binds for a request, or undefined when it does not match. */
function matchPattern(
  pattern: Pattern,
  host: string,
  path: string,
): Record<string, string> | undefined {
  const subject = pattern.absolute ? `//${host}${path}` : path;
  const m = pattern.regex.exec(subject);
  if (m == null) return undefined;
  const bound: Record<string, string> = {};
  pattern.names.forEach((name, k) => {
    bound[name] = m[k + 1];
  });
  return bound;
}

/** `:name` in `template` replaced by what the pattern bound; unbound names stay as written. */
function substitute(template: string, bound: Record<string, string>): string {
  return template.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (all, name: string) =>
    Object.hasOwn(bound, name) ? bound[name] : all,
  );
}

// ---------------------------------------------------------------------------------------------
// _headers

export interface HeaderRule {
  pattern: string;
  /** `[name, value]` in file order; a name may repeat. */
  set: [string, string][];
  /** Names given as `! Name`, in file order. */
  remove: string[];
}

interface CompiledHeaderRule extends HeaderRule {
  compiled: Pattern;
}

export type ParseResult<T> = { rules: T[] } | { error: string };

/**
 * Parse a `_headers` file. A line at column 0 starts a rule (a path or an absolute URL); each
 * indented line under it is `Name: value` or `! Name`. `#` starts a comment line. A file over
 * the limits, or with a line that is neither, is an error: the caller ignores the whole file.
 */
export function parseHeadersFile(text: string): ParseResult<HeaderRule> {
  const rules: HeaderRule[] = [];
  const lines = text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const at = `line ${index + 1}`;
    if (line.length > MAX_HEADER_LINE) {
      return { error: `${at} is longer than ${MAX_HEADER_LINE} characters` };
    }
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      if (compilePattern(trimmed) == null) return { error: `${at}: ${trimmed} is no URL pattern` };
      rules.push({ pattern: trimmed, set: [], remove: [] });
      if (rules.length > MAX_HEADER_RULES) {
        return { error: `more than ${MAX_HEADER_RULES} rules` };
      }
      continue;
    }
    const rule = rules.at(-1);
    if (rule == null) return { error: `${at}: a header before any URL pattern` };
    if (trimmed.startsWith("!")) {
      const name = trimmed.slice(1).trim();
      if (!isHeaderName(name)) return { error: `${at}: ${name} is no header name` };
      rule.remove.push(name);
      continue;
    }
    const colon = trimmed.indexOf(":");
    const name = colon < 0 ? "" : trimmed.slice(0, colon).trim();
    if (!isHeaderName(name)) return { error: `${at}: expected "Name: value"` };
    rule.set.push([name, trimmed.slice(colon + 1).trim()]);
  }
  return { rules };
}

function isHeaderName(name: string): boolean {
  return /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name);
}

/**
 * The header changes for a request: every matching rule, in file order. A header two rules (or
 * one rule twice) set is joined with `, `; `! Name` drops what earlier rules set and the
 * response's own value. Protected headers are left out.
 */
export function headerChanges(
  rules: readonly HeaderRule[],
  host: string,
  path: string,
): { set: Map<string, string>; remove: Set<string> } {
  const set = new Map<string, string>();
  const names = new Map<string, string>();
  const remove = new Set<string>();
  for (const rule of rules) {
    const compiled = (rule as CompiledHeaderRule).compiled ?? compilePattern(rule.pattern);
    if (compiled == null) continue;
    const bound = matchPattern(compiled, host, path);
    if (bound == null) continue;
    for (const raw of rule.remove) {
      const name = raw.toLowerCase();
      if (PROTECTED_HEADERS.has(name)) continue;
      set.delete(name);
      remove.add(name);
    }
    for (const [raw, template] of rule.set) {
      const name = raw.toLowerCase();
      if (PROTECTED_HEADERS.has(name)) continue;
      const value = substitute(template, bound);
      const before = set.get(name);
      set.set(name, before == null ? value : `${before}, ${value}`);
      if (!names.has(name)) names.set(name, raw);
      remove.delete(name);
    }
  }
  const named = new Map<string, string>();
  for (const [name, value] of set) named.set(names.get(name) ?? name, value);
  return { set: named, remove };
}

/** Apply the matching rules to `headers` in place. */
export function applyHeaderRules(
  headers: Headers,
  rules: readonly HeaderRule[],
  host: string,
  path: string,
): void {
  const { set, remove } = headerChanges(rules, host, path);
  for (const name of remove) headers.delete(name);
  for (const [name, value] of set) headers.set(name, value);
}

// ---------------------------------------------------------------------------------------------
// _redirects

/** 200 rewrites; the others redirect. */
export const REDIRECT_STATUSES = [200, 301, 302, 303, 307, 308] as const;
export type RedirectStatus = (typeof REDIRECT_STATUSES)[number];

export interface RedirectRule {
  from: string;
  to: string;
  status: RedirectStatus;
}

/**
 * Parse a `_redirects` file: `from to [status]` per line, `#` comments. The status defaults to
 * 302, as on Cloudflare (Netlify defaults to 301; a build should always write it). A `!` after
 * the status (Netlify's "force") is accepted and changes nothing: rules always apply before
 * files. A line that is no rule is dropped with a warning; a file over the limits is an error.
 */
export function parseRedirectsFile(
  text: string,
  warn: (message: string) => void = () => {},
): ParseResult<RedirectRule> {
  const rules: RedirectRule[] = [];
  let staticRules = 0;
  let dynamicRules = 0;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const at = `line ${index + 1}`;
    if (line.length > MAX_REDIRECT_LINE) {
      return { error: `${at} is longer than ${MAX_REDIRECT_LINE} characters` };
    }
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const [from, to, rawStatus, ...rest] = trimmed.split(/\s+/);
    const status = rawStatus == null ? 302 : Number(rawStatus.replace(/!$/, ""));
    const rule = { from, to, status } as RedirectRule;
    const problem =
      rest.length > 0
        ? "has more than three fields"
        : to == null
          ? "has no target"
          : !(REDIRECT_STATUSES as readonly number[]).includes(status) ||
              !/^\d{3}!?$/.test(rawStatus ?? "302")
            ? `has the unsupported status ${rawStatus}`
            : !from.startsWith("/") || compilePattern(from) == null
              ? "matches no site path (domain-level rules are Caddy's)"
              : status === 200 && !to.startsWith("/")
                ? "rewrites to another host (200 serves this site's files only)"
                : !to.startsWith("/") && !/^https?:\/\//i.test(to)
                  ? "has a target that is neither a path nor an http(s) URL"
                  : undefined;
    if (problem != null) {
      warn(`${at} ${problem}; ignoring it`);
      continue;
    }
    if (/[*:]/.test(from)) dynamicRules++;
    else staticRules++;
    if (staticRules > MAX_STATIC_REDIRECTS || dynamicRules > MAX_DYNAMIC_REDIRECTS) {
      return {
        error: `more than ${MAX_STATIC_REDIRECTS} static or ${MAX_DYNAMIC_REDIRECTS} dynamic rules`,
      };
    }
    rules.push(rule);
  }
  return { rules };
}

export interface RedirectMatch {
  status: RedirectStatus;
  /** For a redirect, the `Location`; for a 200, the site path to serve. */
  location: string;
}

/**
 * The first rule that matches `path`, with its target's placeholders filled in. The request's
 * query string is kept when the target has none of its own.
 */
export function matchRedirect(
  rules: readonly RedirectRule[],
  path: string,
  search: string,
): RedirectMatch | undefined {
  for (const rule of rules) {
    const compiled = compilePattern(rule.from);
    if (compiled == null) continue;
    const bound = matchPattern(compiled, "", path);
    if (bound == null) continue;
    // A path target stays on this site: a splat taken from `/old//evil.com` (the URL parser keeps
    // `//` and reads `\` as `/`) would otherwise make `//evil.com`, a redirect to any host.
    const filled = substitute(rule.to, bound);
    const target = rule.to.startsWith("/") ? filled.replace(/^[/\\]+/, "/") : filled;
    const location = rule.status !== 200 && !target.includes("?") ? `${target}${search}` : target;
    return { status: rule.status, location };
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Reading

export interface SiteRules {
  headers: HeaderRule[];
  redirects: RedirectRule[];
}

export const NO_SITE_RULES: SiteRules = { headers: [], redirects: [] };

/**
 * Both files of a site. A missing file has no rules; a malformed one is logged and ignored, as a
 * malformed `.site/config.json` is, so a typo does not take the site offline.
 */
export async function readSiteRules(files: FilesApi, site: string): Promise<SiteRules> {
  const headers = await readRulesFile(files, site, HEADERS_FILE, (text) => parseHeadersFile(text));
  const redirects = await readRulesFile(files, site, REDIRECTS_FILE, (text) =>
    parseRedirectsFile(text, (message) =>
      console.warn(`sites: ${site} has a bad rule in ${REDIRECTS_FILE}: ${message}`),
    ),
  );
  if (headers.length === 0 && redirects.length === 0) return NO_SITE_RULES;
  return {
    headers: headers.map((rule) => {
      const compiled = compilePattern(rule.pattern) as Pattern;
      return Object.assign(rule, { compiled });
    }),
    redirects,
  };
}

async function readRulesFile<T>(
  files: FilesApi,
  site: string,
  name: string,
  parse: (text: string) => ParseResult<T>,
): Promise<T[]> {
  const path = `/${site}/${name}`;
  if ((await statFile(files, path)) == null) return [];
  const parsed = parse(await readAllText(files, path));
  if ("error" in parsed) {
    console.warn(`sites: ${site} has a malformed ${name}, ignoring it: ${parsed.error}`);
    return [];
  }
  return parsed.rules;
}

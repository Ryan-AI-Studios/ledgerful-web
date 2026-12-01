// Read the Content-Security-Policy that a build output serves for a path, and
// the script-src hashes out of it.
//
// Design note: this does NOT emulate Vercel's routing phases (`handle`,
// `hit`/`miss`/`error`), conditional rules (`has`/`missing`/`methods`), `dest`
// rewrites or `override`. Emulating them partially produces confident wrong
// answers, which is worse than refusing. Instead the route table is reduced to
// the rules that carry a CSP, and the caller asserts the preconditions that make
// that reduction sound:
//   - every CSP-bearing rule is unconditional, not `important`, not an override,
//     carries no `dest`/`status`/`check`, and is `continue: true`;
//   - no CSP-bearing rule appears after a `handle` phase marker;
//   - no route carries a `transforms` entry that touches Content-Security-Policy;
//   - no rule without `src` carries headers;
//   - every `src` compiles.
// In addition, the caller checks that no manifest route is captured first by a
// terminal non-CSP rule (a redirect, a `dest` rewrite or a `check`), which would
// mean the page is not served at that path at all.
//
// Scope boundary: edge middleware (`middlewarePath`) would be able to rewrite or
// override the CSP at runtime; if a build ever contains it, this check refuses.

const CSP = "content-security-policy";

export function headerValue(route, name = CSP) {
  if (!route.headers) return null;
  const found = [];
  for (const [key, value] of Object.entries(route.headers)) {
    if (key.toLowerCase() === name) found.push(value);
  }
  if (found.length > 1) throw new Error(`two case-variant ${name} headers on one rule cannot be ordered`);
  return found.length === 1 ? found[0] : null;
}

// A transform can rewrite headers, and a header target may be named or matched
// by a regex, so scan keys and values at any depth rather than one shape.
function mentionsCsp(value) {
  if (typeof value === "string") return value.toLowerCase().includes(CSP);
  if (Array.isArray(value)) return value.some(mentionsCsp);
  if (value && typeof value === "object") {
    return Object.entries(value).some(([key, nested]) => mentionsCsp(key) || mentionsCsp(nested));
  }
  return false;
}

function compile(route) {
  try {
    return new RegExp(route.src, route.caseSensitive === false ? "i" : "");
  } catch {
    throw new Error(`route src cannot be evaluated: ${route.src}`);
  }
}

// Every src rule, in file order, regardless of whether it carries a CSP. Used to
// check that a manifest route is not captured by a terminal rule.
// Edge middleware can rewrite paths and replace the CSP at runtime, so a build
// that contains it is refused outright - checked over every route, including any
// placed after a phase marker.
function refuseMiddleware(config) {
  for (const route of config.routes ?? []) {
    if (route.middlewarePath || route.middlewareRawSrc) {
      throw new Error(`edge middleware cannot be evaluated: ${route.middlewarePath ?? route.middlewareRawSrc}`);
    }
  }
}

// Rules only up to the first phase marker. After a `handle`, Vercel runs a phase
// machine that this check does not model, so nothing past the boundary is
// interpreted. Routing interception (redirects, rewrites, conditional rules) is
// deliberately not analysed at all: see the scope note at the top.
export function compileAllRoutes(config) {
  refuseMiddleware(config);
  const rules = [];
  for (const route of config.routes ?? []) {
    if (route.handle) break;
    if (typeof route.src !== "string") continue;
    rules.push({ route, regex: compile(route) });
  }
  return rules;
}

export function compileRoutes(config) {
  refuseMiddleware(config);
  const table = [];
  let seenPhase = false;

  for (const route of config.routes ?? []) {
    if (mentionsCsp(route.transforms)) {
      throw new Error(`a transform rewrites ${CSP}, which cannot be evaluated`);
    }

    if (typeof route.src !== "string") {
      if (route.handle) seenPhase = true;
      if (route.headers && Object.keys(route.headers).length > 0) {
        throw new Error(`routing construct without src carries headers: ${JSON.stringify(route).slice(0, 120)}`);
      }
      continue;
    }

    const csp = headerValue(route);
    if (csp === null) continue;

    const regex = compile(route);
    if (seenPhase) throw new Error(`CSP rule appears after a routing phase marker and cannot be ordered: ${route.src}`);
    if (route.has || route.missing || route.methods) throw new Error(`conditional CSP rule cannot be evaluated: ${route.src}`);
    if (route.important) throw new Error(`CSP rule marked important cannot be ordered: ${route.src}`);
    if (route.override) throw new Error(`override CSP rule cannot be modelled: ${route.src}`);
    if (route.dest || route.status || route.check) {
      throw new Error(`CSP rule that rewrites or terminates routing cannot be modelled: ${route.src}`);
    }
    if (route.continue !== true) throw new Error(`CSP rule that terminates routing cannot be modelled: ${route.src}`);

    table.push({ route, regex, csp });
  }

  return table;
}

// The last matching rule wins, so this walks in order and keeps the last match.
export function servedCsp(table, pathname) {
  let csp = null;
  for (const { regex, csp: value } of table) {
    if (regex.test(pathname)) csp = value;
  }
  return csp;
}

// CSP Level 3 §2.2.1: within a policy, the first occurrence of a directive is
// the one enforced; later duplicates are ignored.
function firstDirective(directives, name) {
  return directives.has(name) ? directives.get(name) : null;
}

// Allowlist rather than denylist: anything in a script directive that is not a
// nonce, a hash, 'self' or 'none' can load code this build did not hash - an
// external host, a scheme, a wildcard, 'strict-dynamic', or an 'unsafe-*'
// keyword - so it is treated as weakening.
// A nonce is deliberately NOT safe: the build output is frozen into an archive,
// so any nonce in it is a static value replayed on every response, which defeats
// script-src rather than protecting it.
const SAFE_TOKENS = new Set(["'self'", "'none'", "'report-sample'", "'inline-speculation-rules'"]);

function isSafeToken(token) {
  const lower = token.toLowerCase();
  if (SAFE_TOKENS.has(lower)) return true;
  if (/^'sha(256|384|512)-[a-z0-9+/=]+'$/i.test(token)) return true;
  return false;
}

// Hashes are compared with a normalised algorithm prefix; the base64 digest is
// case-sensitive and is left alone.
export function normaliseHash(hash) {
  return hash.replace(/^sha(256|384|512)-/i, (prefix) => prefix.toLowerCase());
}

function scriptHashes(tokens) {
  return tokens
    .filter((token) => /^'sha(256|384|512)-[a-z0-9+/=]+'$/i.test(token))
    .map((token) => normaliseHash(token.slice(1, -1)))
    .sort();
}

// Returns { hashes, weakened, multiPolicy, allHashes } or null when no script
// directive exists at all.
//
// Element scripts are governed by `script-src-elem` when present, falling back
// to `script-src` and then `default-src`. `eval()` stays governed by
// `script-src` (falling back to `default-src`), and inline event handlers by
// `script-src-attr` (falling back to `script-src`), so weakness is judged across
// all of them rather than only the directive that carries hashes.
//
// A comma-separated header declares several policies that browsers enforce as
// an intersection; this check does not evaluate that, and reports it instead.
export function scriptSrc(csp) {
  const multiPolicy = csp.includes(",");

  const directives = new Map();
  for (const part of csp.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...tokens] = trimmed.split(/\s+/);
    const key = name.toLowerCase();
    if (!directives.has(key)) directives.set(key, tokens);
  }

  const element = firstDirective(directives, "script-src-elem");
  const fallback = firstDirective(directives, "script-src");
  const attribute = firstDirective(directives, "script-src-attr");
  const defaultSrc = firstDirective(directives, "default-src");

  const source = element ?? fallback ?? defaultSrc;
  if (!source) return null;

  const hashes = scriptHashes(source);
  const policies = [fallback, element, attribute, defaultSrc].filter((tokens) => tokens !== null);
  // With script-src-elem set but neither script-src nor default-src, eval() is
  // unrestricted, so the policy is weakened even if every hash is good.
  const missingEvalPolicy = element !== null && fallback === null && defaultSrc === null;
  const weakened = missingEvalPolicy || policies.some((tokens) => tokens.some((token) => !isSafeToken(token)));
  // Every hash declared anywhere in the policy still has to belong to this
  // build, including stale ones left in script-src beside script-src-elem.
  const allHashes = [...new Set(policies.flatMap((tokens) => scriptHashes(tokens)))];

  return { hashes, weakened, multiPolicy, allHashes };
}

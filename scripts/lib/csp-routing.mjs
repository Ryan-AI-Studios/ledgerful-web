// Read the Content-Security-Policy that a build output serves for a path, and
// the script-src hashes out of it.
//
// Design note: this does NOT emulate Vercel's routing phases (`handle`,
// `hit`/`miss`/`error`), conditional rules (`has`/`missing`/`methods`), `dest`
// rewrites or `override`. Emulating them partially produces confident wrong
// answers, which is worse than refusing. Instead the route table is reduced to
// the rules that carry a CSP and the caller asserts the preconditions that make
// that reduction sound:
//   - every CSP-bearing rule is unconditional, not `important`, not an override,
//     carries no `dest`/`status`/`check`, and is `continue: true`;
//   - no CSP-bearing rule appears after a `handle` phase marker, because a
//     filesystem hit can jump over rules in ways this check does not model;
//   - no route carries a `transforms` entry that touches Content-Security-Policy;
//   - no rule without `src` carries headers;
//   - every `src` compiles.
// If a future build breaks any of those, the check fails and a human decides,
// rather than the check guessing.
//
// Scope boundary: routing that never produces a 200 (redirects, 404s) is not
// modelled here. It is covered by the link crawl and the browser tests, and it
// cannot change which CSP a served page receives.

const CSP = "content-security-policy";

export function headerValue(route, name = CSP) {
  if (!route.headers) return null;
  for (const [key, value] of Object.entries(route.headers)) {
    if (key.toLowerCase() === name) return value;
  }
  return null;
}

export function compileRoutes(config) {
  const table = [];
  let seenPhase = false;

  for (const route of config.routes ?? []) {
    if (route.transforms && JSON.stringify(route.transforms).toLowerCase().includes(CSP)) {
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

    let regex;
    try {
      regex = new RegExp(route.src);
    } catch {
      throw new Error(`route src cannot be evaluated: ${route.src}`);
    }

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

function isWeakening(token) {
  const normalised = token.toLowerCase();
  return (
    normalised === "'unsafe-inline'" ||
    normalised === "'unsafe-eval'" ||
    normalised === "'wasm-unsafe-eval'" ||
    normalised === "'unsafe-hashes'" ||
    normalised === "*" ||
    normalised === "data:" ||
    normalised === "blob:" ||
    normalised === "filesystem:" ||
    normalised === "http:" ||
    normalised === "https:" ||
    normalised === "ws:" ||
    normalised === "wss:" ||
    normalised === "*:80" ||
    normalised === "*:443" ||
    /^[a-z][a-z0-9+.-]*:\/\/\*/.test(normalised) ||
    /^\*\./.test(normalised)
  );
}

// Returns { hashes, weakened, multiPolicy } or null when no script directive
// exists at all.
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

  const hashes = source
    .filter((token) => /^'sha256-[A-Za-z0-9+/=]+'$/.test(token))
    .map((token) => token.slice(1, -1))
    .sort();

  const policies = [fallback, element, attribute, defaultSrc].filter((tokens) => tokens !== null);
  const weakened = policies.some((tokens) => tokens.some(isWeakening));

  return { hashes, weakened, multiPolicy };
}

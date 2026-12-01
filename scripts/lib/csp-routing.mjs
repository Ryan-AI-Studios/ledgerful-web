// Read the Content-Security-Policy that a build output serves for a path, and
// the script-src hashes out of it.
//
// Design note: this does NOT emulate Vercel's routing phases (`handle`,
// `hit`/`miss`/`error`), conditional rules (`has`/`missing`/`methods`), `dest`
// rewrites or `important`. Emulating them partially produces confident wrong
// answers, which is worse than refusing. Instead the route table is reduced to
// the rules that carry a CSP and the caller asserts the preconditions that make
// that reduction sound:
//   - every CSP-bearing rule is unconditional, not `important`, and
//     `continue: true`, so the serving rule is simply the last one that matches;
//   - no rule without `src` carries headers;
//   - every `src` compiles.
// If a future build breaks any of those, the check fails and a human decides,
// rather than the check guessing.
//
// Scope boundary: routing that never produces a 200 (redirects, 404s) is not
// modelled here. It is covered by the link crawl and the browser tests, and it
// cannot change which CSP a served page receives.

export function compileRoutes(config) {
  const table = [];
  for (const route of config.routes ?? []) {
    if (typeof route.src !== "string") {
      if (route.headers && Object.keys(route.headers).length > 0) {
        throw new Error(`routing construct without src carries headers: ${JSON.stringify(route).slice(0, 120)}`);
      }
      continue;
    }
    let regex;
    try {
      regex = new RegExp(route.src);
    } catch {
      throw new Error(`route src cannot be evaluated: ${route.src}`);
    }
    const csp = headerValue(route);
    if (csp === null) continue;
    if (route.has || route.missing || route.methods) {
      throw new Error(`conditional CSP rule cannot be evaluated: ${route.src}`);
    }
    if (route.important) {
      throw new Error(`CSP rule marked important cannot be ordered: ${route.src}`);
    }
    if (route.continue !== true) {
      throw new Error(`CSP rule that terminates routing cannot be modelled: ${route.src}`);
    }
    table.push({ route, regex, csp });
  }
  return table;
}

export function headerValue(route, name = "content-security-policy") {
  if (!route.headers) return null;
  for (const [key, value] of Object.entries(route.headers)) {
    if (key.toLowerCase() === name) return value;
  }
  return null;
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
    normalised === "'unsafe-hashes'" ||
    normalised === "*" ||
    normalised === "data:" ||
    normalised === "blob:" ||
    normalised === "http:" ||
    normalised === "https:" ||
    /^https?:\/\/\*/.test(normalised) ||
    /^\*\./.test(normalised)
  );
}

// Returns { hashes, weakened } or null when no script-src directive exists.
//
// Element scripts are governed by `script-src-elem` when present, falling back
// to `script-src`. `eval()` stays governed by `script-src`, and inline event
// handlers by `script-src-attr` (falling back to `script-src`), so weakness is
// judged across all three rather than only the directive that carries hashes.
export function scriptSrc(csp) {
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
  const source = element ?? fallback;
  if (!source) return null;

  const hashes = source
    .filter((token) => /^'sha256-[A-Za-z0-9+/=]+'$/.test(token))
    .map((token) => token.slice(1, -1))
    .sort();

  const weakened = [fallback, element, attribute].some((tokens) => tokens !== null && tokens.some(isWeakening));

  return { hashes, weakened };
}

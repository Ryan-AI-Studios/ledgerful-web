// Resolve which Content-Security-Policy Vercel's build output will actually
// serve for a given path, and read the script-src hashes out of it.
//
// The platform walks `routes` in order: every matching rule with
// `continue: true` applies, a later rule overrides an earlier one for the same
// header, and the first matching rule that does not continue ends the chain.
//
// This exists because comparing a page against a union of every header in the
// build hides exactly the failures that matter: a header attached to the wrong
// route, a route whose rule was dropped, a fallback that overrides the
// per-route rules. But the emulation is deliberately narrow, and anything it
// cannot model is an error rather than a guess:
//   - a rule that cannot be compiled to a RegExp is an error;
//   - a conditional rule (`has`, `missing`, `methods`) that carries a CSP is an
//     error, because this check cannot prove it does or does not apply;
//   - conditional rules without a CSP never apply to the plain GETs we check,
//     so they are skipped;
//   - phase markers (rules without `src`) carry no headers in this project's
//     output; if one ever does, that is an error.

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
    const conditional = Boolean(route.has || route.missing || route.methods);
    if (conditional && headerValue(route)) {
      throw new Error(`conditional CSP rule cannot be evaluated: ${route.src}`);
    }
    table.push({ route, regex, conditional });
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

export function servedCsp(table, pathname) {
  let csp = null;
  for (const { route, regex, conditional } of table) {
    if (!regex.test(pathname)) continue;
    if (conditional) continue; // a plain GET does not satisfy the predicate
    const value = headerValue(route);
    if (value !== null) csp = value;
    if (route.continue === true) continue;
    break;
  }
  return csp;
}

// Browsers use `script-src-elem` in preference to `script-src` for <script>
// elements, so a policy that sets it must be judged on it.
//
// Returns { hashes, weakened } or null when neither directive is present.
export function scriptSrc(csp) {
  const directives = new Map();
  for (const part of csp.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...tokens] = trimmed.split(/\s+/);
    directives.set(name.toLowerCase(), tokens);
  }
  const tokens = directives.get("script-src-elem") ?? directives.get("script-src");
  if (!tokens) return null;

  const hashes = tokens
    .filter((token) => /^'sha256-[A-Za-z0-9+/=]+'$/.test(token))
    .map((token) => token.slice(1, -1))
    .sort();

  const weakened = tokens.some((token) => {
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
  });

  return { hashes, weakened };
}

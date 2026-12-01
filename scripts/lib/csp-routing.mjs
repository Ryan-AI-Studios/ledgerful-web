// Resolve which Content-Security-Policy Vercel's build output will actually
// serve for a given path, by walking the `routes` array the way the platform
// does: every matching rule with `continue: true` applies, a later rule
// overrides an earlier one for the same header, and the first matching rule
// that does not continue ends the chain.
//
// This exists because comparing a page against a union of every header in the
// build hides exactly the failures that matter: a header attached to the wrong
// route, a route whose rule was dropped, a fallback that overrides the
// per-route rules.

export function compileRoutes(config) {
  const table = [];
  for (const route of config.routes ?? []) {
    if (typeof route.src !== "string") continue;
    let regex;
    try {
      regex = new RegExp(route.src);
    } catch {
      continue;
    }
    table.push({ route, regex });
  }
  return table;
}

export function servedCsp(table, pathname) {
  let csp = null;
  for (const { route, regex } of table) {
    if (!regex.test(pathname)) continue;
    if (route.headers) {
      for (const [key, value] of Object.entries(route.headers)) {
        if (key.toLowerCase() === "content-security-policy") csp = value;
      }
    }
    if (route.continue === true) continue;
    break;
  }
  return csp;
}

// Returns { hashes, weakened } for the script-src directive, or null when the
// directive is absent. `hashes` may be empty, which the caller must treat as a
// failure rather than as "no policy".
export function scriptSrc(csp) {
  const directive = csp
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.split(/\s+/)[0].toLowerCase() === "script-src");
  if (!directive) return null;
  const tokens = directive.split(/\s+/).slice(1);
  return {
    hashes: tokens
      .filter((token) => /^'sha256-[A-Za-z0-9+/=]+'$/.test(token))
      .map((token) => token.slice(1, -1))
      .sort(),
    weakened: tokens.some((token) => token === "'unsafe-inline'" || token === "*" || token === "'unsafe-eval'"),
  };
}

// Evaluate a robots.txt body the way a crawler applies it to the `*` group.
//
// Dependency-free on purpose: the deploy job that also runs the artifact gate
// has no `node_modules` (it only installs the Vercel CLI globally), so a gate
// that imported a parser would fail closed at `ERR_MODULE_NOT_FOUND` instead of
// judging the artifact.
//
// Why not the line-anchored regex the first draft used: `Disallow: /*` blocks
// every path even beside `Allow: /`, a trailing `# comment` hides the directive
// from a `$`-anchored pattern, and directives are case-insensitive. All three
// were accepted as "allowed" by `/^Disallow: \/$/m`.

function directive(line) {
  const withoutComment = line.split("#", 1)[0].trim();
  if (!withoutComment) return null;
  const colon = withoutComment.indexOf(":");
  if (colon < 1) return null;
  const name = withoutComment.slice(0, colon).trim().toLowerCase();
  const value = withoutComment.slice(colon + 1).trim();
  return { name, value };
}

/**
 * @param {string} body
 * @returns {{ rules: Array<{type: "allow"|"disallow", value: string}>, sitemaps: string[], groups: number }}
 */
export function parseRobotsTxt(body) {
  const sitemaps = [];
  const groups = [];
  let current = null;

  for (const raw of body.split(/\r?\n/)) {
    const parsed = directive(raw);
    if (!parsed) continue;
    const { name, value } = parsed;
    if (name === "sitemap") {
      sitemaps.push(value);
      continue;
    }
    if (name === "user-agent") {
      // A new user-agent line starts a group unless it extends the current one
      // (consecutive user-agent lines share the rules that follow).
      if (!current || current.rules.length > 0) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if (name === "allow" || name === "disallow") {
      if (!current) {
        current = { agents: ["*"], rules: [] };
        groups.push(current);
      }
      current.rules.push({ type: name, value });
    }
  }

  const wildcard = groups.filter((group) => group.agents.includes("*"));
  return {
    rules: wildcard.flatMap((group) => group.rules),
    sitemaps,
    groups: groups.length,
  };
}

// `/`, `/*`, `/**`, `/*$`, `/$` and `*` all match every path: `$` is an
// end-of-match anchor and a star repeats, so the first fix that only knew `/`
// and `/*` still accepted `Disallow: /**` and `Disallow: /*$`.
function matchesEveryPath(value) {
  const bare = value.endsWith("$") ? value.slice(0, -1) : value;
  if (bare === "") return false; // an empty Disallow allows everything
  const withoutSlash = bare.startsWith("/") ? bare.slice(1) : bare;
  return /^\**$/.test(withoutSlash);
}

/**
 * The `*` group's effect on the site root.
 */
export function robotsPolicy(body) {
  const parsed = parseRobotsTxt(body);
  const disallow = parsed.rules.filter((rule) => rule.type === "disallow");
  const allow = parsed.rules.filter((rule) => rule.type === "allow");
  return {
    blocksRoot: disallow.some((rule) => matchesEveryPath(rule.value)),
    allowsRoot: allow.some((rule) => matchesEveryPath(rule.value)),
    ruleCount: parsed.rules.length,
    sitemaps: parsed.sitemaps,
    groups: parsed.groups,
  };
}

// `X-Robots-Tag` uses the same directive vocabulary as the meta tag.
export function headerBlocksIndexing(value) {
  if (typeof value !== "string") return false;
  return value
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .some((token) => {
      const [first, second] = token.split(":", 2).map((part) => part.trim());
      const blocking = new Set(["noindex", "nofollow", "none"]);
      return blocking.has(first) || blocking.has(second);
    });
}

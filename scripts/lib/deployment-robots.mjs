function tokens(value) {
  return value.toLowerCase().split(",").map((token) => token.trim());
}

export function expectedIndexing(baseUrl, value) {
  if (value === "true") return true;
  if (value === "false" || (!baseUrl && value === undefined)) return false;
  throw new Error("Hosted deploy checks require an explicit EXPECT_INDEXING=true or false");
}

export function robotsMetaMatches(values, status, expectIndexing) {
  const directives = values.map(tokens);
  if (status === 404) {
    return directives.some((list) => list.length === 1 && list[0] === "noindex");
  }
  if (directives.length !== 1) return false;
  const [list] = directives;
  const expected = expectIndexing ? ["follow", "index"] : ["nofollow", "noindex"];
  return new Set(list).size === list.length &&
    expected.every((token) => list.includes(token)) &&
    list.every((token) => expected.includes(token) || (!expectIndexing && token === "nocache"));
}

export function robotsHeaderBlocks(value) {
  return value !== null && tokens(value).some((token) => {
    const [first, second] = token.split(":", 2).map((part) => part.trim());
    const blocking = ["noindex", "nofollow", "none", "unavailable_after"];
    return blocking.includes(first) || blocking.includes(second);
  });
}

export function robotsTxtMatches(body, expectIndexing) {
  const directives = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.split("#", 1)[0].trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon < 1) return false;
    const name = line.slice(0, colon).toLowerCase().trim();
    const value = line.slice(colon + 1).trim();
    if (name !== "sitemap") directives.push([name, value]);
  }
  const expected = expectIndexing ? "allow" : "disallow";
  return directives.length === 2 &&
    directives[0][0] === "user-agent" && directives[0][1] === "*" &&
    directives[1][0] === expected && directives[1][1] === "/";
}

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "parse5";
import { expectedIndexingPolicy, isIndexingAllowed } from "../src/lib/indexing-policy.mjs";
import { robotsPolicy } from "./lib/robots-txt.mjs";

const args = process.argv.slice(2);
const targetFlag = args.indexOf("--target");
if (targetFlag !== -1 && !args[targetFlag + 1]) {
  console.error("indexing: --target requires preview or production");
  process.exit(2);
}
const target = targetFlag === -1 ? undefined : args[targetFlag + 1];

const robots = await readFile(".next/server/app/robots.txt.body", "utf8");
const homepage = await readFile(".next/server/app/index.html", "utf8");
const indexingAllowed = isIndexingAllowed(
  process.env.NEXT_PUBLIC_ALLOW_INDEXING,
  process.env.VERCEL_ENV,
);

// With a target the expectation comes from the deployment intent, not from the
// environment the build happened to have. That is what makes an unset
// VERCEL_ENV a failure instead of a silently "correct" noindex build.
if (target !== undefined) {
  const expected = expectedIndexingPolicy(target);
  if (indexingAllowed !== expected.allowed) {
    console.error(
      `indexing: ${target} requires indexingAllowed=${expected.allowed}, the build environment yields ${indexingAllowed} ` +
        `(NEXT_PUBLIC_ALLOW_INDEXING=${JSON.stringify(process.env.NEXT_PUBLIC_ALLOW_INDEXING ?? null)}, ` +
        `VERCEL_ENV=${JSON.stringify(process.env.VERCEL_ENV ?? null)})`,
    );
    process.exit(1);
  }
}

function findRobotsContent(html) {
  const document = parse(html);
  const stack = [document];

  while (stack.length > 0) {
    const node = stack.pop();
    if (
      node?.nodeName === "meta" &&
      node.attrs?.some(
        (attribute) =>
          attribute.name === "name" && attribute.value === "robots",
      )
    ) {
      return node.attrs.find((attribute) => attribute.name === "content")
        ?.value;
    }
    if (node?.childNodes) stack.push(...node.childNodes);
  }

  return undefined;
}

const robotsContent = findRobotsContent(homepage);
assert.ok(robotsContent, "the homepage must emit robots metadata");

// Semantic robots.txt evaluation: a regex per line accepts `Disallow: /*`, a
// trailing comment, or a lower-case directive as "allowed".
const policy = robotsPolicy(robots);
const tokens = (value) =>
  value
    .split(",")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

if (indexingAllowed) {
  assert.equal(
    policy.allowsRoot,
    true,
    "robots.txt must allow crawling when indexing is explicitly enabled",
  );
  assert.equal(
    policy.blocksRoot,
    false,
    "robots.txt must not block all crawling when indexing is enabled",
  );
  assert.ok(
    tokens(robotsContent).includes("index") && tokens(robotsContent).includes("follow"),
    "the homepage must emit index,follow metadata when indexing is enabled",
  );
  assert.ok(
    !tokens(robotsContent).includes("noindex") && !tokens(robotsContent).includes("nofollow"),
    "the homepage must not emit noindex or nofollow when indexing is enabled",
  );
} else {
  assert.equal(
    policy.blocksRoot,
    true,
    "robots.txt must disallow all crawling unless indexing is explicitly enabled",
  );
  assert.equal(
    policy.allowsRoot,
    false,
    "robots.txt must not allow site-wide crawling by default",
  );
  assert.ok(
    tokens(robotsContent).includes("noindex") && tokens(robotsContent).includes("nofollow"),
    "the homepage must emit noindex,nofollow metadata by default",
  );
}

console.log(
  `Indexing policy passed (${indexingAllowed ? "enabled" : "fail-safe noindex"}).`,
);

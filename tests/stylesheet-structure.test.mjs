import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** Preludes of blocks, such as `.a, .b` or `@media print`. */
function preludes(source) {
  return [...source.matchAll(/([^{};]+)\{/g)].map((match) => match[1].trim());
}

// A rule pasted into a selector list is invalid. The browser then drops the
// whole rule without a message, and the build does not complain.
test("no block sits inside a selector list", () => {
  const broken = (source) =>
    preludes(source).filter((p) => p.startsWith(",") || p.endsWith(",") || (!p.startsWith("@") && p.includes("@")));
  assert.deepEqual(broken(".a,\n@media screen { .b { color: red } }"), [".a,\n@media screen"]);
  assert.ok(preludes(css).length > 500);
  assert.deepEqual(broken(css), []);
});

test("blocks in the stylesheet are balanced", () => {
  const text = css.replace(/"[^"]*"|'[^']*'/g, "");
  assert.equal(text.split("{").length, text.split("}").length);
});

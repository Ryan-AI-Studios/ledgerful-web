import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { inlineScriptBodies } from "../scripts/lib/workflow-inline-scripts.mjs";

const WORKFLOWS = [
  ".github/workflows/deploy-prebuilt.yml",
  ".github/workflows/vercel-prebuilt.yml",
];

test("no inline node script contains a single quote", async () => {
  for (const file of WORKFLOWS) {
    const text = await readFile(file, "utf8");
    const scripts = inlineScriptBodies(text);
    assert.ok(scripts.length > 0, `${file} has no inline node scripts; did the marker change?`);
    for (const { startLine, body } of scripts) {
      assert.ok(
        !body.includes("'"),
        `${file}:${startLine} has an apostrophe inside a single-quoted node script; the shell will split it and shift process.argv`,
      );
    }
  }
});

test("the scanner actually detects the 2026-12-10 defect", () => {
  const broken = [
    "          node --input-type=module -e '",
    "            const expectedArchive = process.argv[1];",
    "            // the target's indexing intent.",
    "            console.log(expectedArchive);",
    "          ' \"$archive_sha\"",
  ].join("\n");
  const [script] = inlineScriptBodies(broken);
  assert.ok(script, "scanner did not find the block");
  assert.match(script.body, /'/, "scanner did not surface the apostrophe");
});

test("the scanner accepts a clean block and a same-line block", () => {
  const clean = [
    "          node --input-type=module -e '",
    "            console.log(process.argv[1]);",
    "          ' \"$archive_sha\"",
    "",
    "          node --input-type=module -e 'console.log(1)'",
  ].join("\n");
  const scripts = inlineScriptBodies(clean);
  assert.equal(scripts.length, 2);
  for (const script of scripts) assert.ok(!script.body.includes("'"));
});

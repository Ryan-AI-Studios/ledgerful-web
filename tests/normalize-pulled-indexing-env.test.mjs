import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../scripts/normalize-pulled-indexing-env.mjs", import.meta.url));

async function run(contents, target) {
  const root = await mkdtemp(path.join(tmpdir(), "normalize-env-"));
  try {
    await mkdir(path.join(root, ".vercel"), { recursive: true });
    const file = path.join(root, ".vercel", `.env.${target}.local`);
    await writeFile(file, contents);
    const result = spawnSync(process.execPath, [cli, target], { cwd: root, encoding: "utf8" });
    return { status: result.status, stderr: result.stderr, text: await readFile(file, "utf8") };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("replaces the sensitive placeholder with the Production intent value", async () => {
  const { status, stderr, text } = await run(
    'VERCEL_ENV="production"\nNEXT_PUBLIC_ALLOW_INDEXING="[SENSITIVE]"\n',
    "production",
  );
  assert.equal(status, 0, stderr);
  assert.match(text, /NEXT_PUBLIC_ALLOW_INDEXING="true"/);
  assert.doesNotMatch(text, /SENSITIVE/);
});

test("leaves a readable pulled value alone", async () => {
  const { status, text } = await run('NEXT_PUBLIC_ALLOW_INDEXING="false"\n', "production");
  assert.equal(status, 0);
  assert.match(text, /NEXT_PUBLIC_ALLOW_INDEXING="false"/);
});

test("adds the opt-in when the pulled file omits it", async () => {
  const { status, text } = await run('VERCEL_ENV="production"\n', "production");
  assert.equal(status, 0);
  assert.match(text, /NEXT_PUBLIC_ALLOW_INDEXING="true"/);
});

test("does not touch a Preview environment", async () => {
  const { status, text } = await run('NEXT_PUBLIC_ALLOW_INDEXING="[SENSITIVE]"\n', "preview");
  assert.equal(status, 0);
  assert.match(text, /\[SENSITIVE\]/);
});

test("rejects an unknown target", async () => {
  const { status } = await run('X="1"\n', "staging");
  assert.equal(status, 2);
});

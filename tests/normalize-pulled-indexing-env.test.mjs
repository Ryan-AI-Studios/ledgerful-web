import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const normalizer = fileURLToPath(new URL("../scripts/normalize-pulled-indexing-env.mjs", import.meta.url));
const writer = fileURLToPath(new URL("../scripts/write-vercel-check-env.mjs", import.meta.url));

async function run(contents, target) {
  const root = await mkdtemp(path.join(tmpdir(), "normalize-env-"));
  try {
    await mkdir(path.join(root, ".vercel"), { recursive: true });
    const file = path.join(root, ".vercel", `.env.${target}.local`);
    await writeFile(file, contents);
    const result = spawnSync(process.execPath, [normalizer, target], { cwd: root, encoding: "utf8" });
    return {
      status: result.status,
      stdout: result.stdout.trim(),
      stderr: result.stderr,
      text: await readFile(file, "utf8"),
      file,
      root,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("replaces the sensitive placeholder with the Production intent value", async () => {
  const { status, stdout, text } = await run(
    'VERCEL_ENV="production"\nNEXT_PUBLIC_ALLOW_INDEXING="[SENSITIVE]"\n',
    "production",
  );
  assert.equal(status, 0);
  assert.equal(stdout, "source=placeholder");
  assert.match(text, /NEXT_PUBLIC_ALLOW_INDEXING="true"/);
  assert.doesNotMatch(text, /SENSITIVE/);
});

test("leaves a readable pulled value alone", async () => {
  const { status, stdout, text } = await run('NEXT_PUBLIC_ALLOW_INDEXING="false"\n', "production");
  assert.equal(status, 0);
  assert.equal(stdout, "source=readable");
  assert.match(text, /NEXT_PUBLIC_ALLOW_INDEXING="false"/);
});

test("adds the opt-in when the pulled file omits it", async () => {
  const { status, stdout, text } = await run('VERCEL_ENV="production"\n', "production");
  assert.equal(status, 0);
  assert.equal(stdout, "source=absent");
  assert.match(text, /VERCEL_ENV="production"\nNEXT_PUBLIC_ALLOW_INDEXING="true"\n$/);
  assert.doesNotMatch(text, /\n\n/);
});

test("handles export, indentation, a BOM and a trailing comment", async () => {
  const { status, stdout, text } = await run(
    '\uFEFFVERCEL_ENV="production"\n  export NEXT_PUBLIC_ALLOW_INDEXING="[SENSITIVE]" # placeholder\n',
    "production",
  );
  assert.equal(status, 0);
  assert.equal(stdout, "source=placeholder");
  assert.match(text, /^NEXT_PUBLIC_ALLOW_INDEXING="true"$/m);
  assert.doesNotMatch(text, /SENSITIVE/);
});

test("refuses duplicate declarations instead of guessing", async () => {
  const { status, stderr } = await run(
    'NEXT_PUBLIC_ALLOW_INDEXING="[SENSITIVE]"\nNEXT_PUBLIC_ALLOW_INDEXING="false"\n',
    "production",
  );
  assert.equal(status, 3, stderr);
});

test("does not touch a Preview environment", async () => {
  const { status, stdout, text } = await run('NEXT_PUBLIC_ALLOW_INDEXING="[SENSITIVE]"\n', "preview");
  assert.equal(status, 0);
  assert.equal(stdout, "source=unchanged");
  assert.match(text, /\[SENSITIVE\]/);
});

test("rejects an unknown target", async () => {
  const { status } = await run('X="1"\n', "staging");
  assert.equal(status, 2);
});

test("the rewritten file still parses for the post-build check", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "normalize-roundtrip-"));
  try {
    await mkdir(path.join(root, ".vercel"), { recursive: true });
    await writeFile(
      path.join(root, ".vercel", ".env.production.local"),
      'VERCEL_ENV="production"\n  export NEXT_PUBLIC_ALLOW_INDEXING="[SENSITIVE]"\n',
    );
    const normalized = spawnSync(process.execPath, [normalizer, "production"], { cwd: root, encoding: "utf8" });
    assert.equal(normalized.status, 0, normalized.stderr);
    const filtered = spawnSync(process.execPath, [writer, "production", ".env.filtered"], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(filtered.status, 0, filtered.stderr);
    const text = await readFile(path.join(root, ".env.filtered"), "utf8");
    assert.match(text, /NEXT_PUBLIC_ALLOW_INDEXING='true'/);
    assert.match(text, /VERCEL_ENV='production'/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

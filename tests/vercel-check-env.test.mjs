import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "..", "scripts", "write-vercel-check-env.mjs");

function fixture(body) {
  const root = mkdtempSync(path.join(tmpdir(), "vercel-check-env-"));
  mkdirSync(path.join(root, ".vercel"), { recursive: true });
  writeFileSync(path.join(root, ".vercel", ".env.preview.local"), body);
  return root;
}

function runScript(root, args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
  const out = path.join(root, ".env.filtered");
  const written = result.status === 0 ? readFileSync(out, "utf8") : null;
  return { ...result, written, root };
}

test("only public values and VERCEL_ENV are written", () => {
  const root = fixture(
    [
      "# pulled environment",
      'SECRET_KEY="do-not-export"',
      'NEXT_PUBLIC_ALLOW_INDEXING="true"',
      'VERCEL_ENV="preview"',
      "",
    ].join("\n"),
  );
  const result = runScript(root, ["preview"]);
  rmSync(root, { recursive: true, force: true });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_ALLOW_INDEXING='true'$/m);
  assert.match(result.written, /^VERCEL_ENV='preview'$/m);
  assert.doesNotMatch(result.written, /SECRET_KEY/);
});

test("shell syntax in a value stays literal", () => {
  const root = fixture('NEXT_PUBLIC_SITE_URL="$(touch pwned)"\n');
  const result = runScript(root, ["preview"]);
  rmSync(root, { recursive: true, force: true });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_SITE_URL='\$\(touch pwned\)'$/m);
});

test("single quotes in a value are escaped, not left to break the file", () => {
  const root = fixture('NEXT_PUBLIC_TAG="it\'s fine"\n');
  const result = runScript(root, ["preview"]);
  rmSync(root, { recursive: true, force: true });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_TAG='it'\\''s fine'$/m);
});

test("a missing pulled env file is exit 2, not an empty pass", () => {
  const root = mkdtempSync(path.join(tmpdir(), "vercel-check-env-"));
  const result = runScript(root, ["production"]);
  rmSync(root, { recursive: true, force: true });

  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read \.vercel\/\.env\.production\.local/);
});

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

function fixture(body, target = "preview") {
  const root = mkdtempSync(path.join(tmpdir(), "vercel-check-env-"));
  mkdirSync(path.join(root, ".vercel"), { recursive: true });
  writeFileSync(path.join(root, ".vercel", `.env.${target}.local`), body);
  return root;
}

function runScript(root, args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
  const out = path.join(root, ".env.filtered");
  const written = result.status === 0 ? readFileSync(out, "utf8") : null;
  rmSync(root, { recursive: true, force: true });
  return { ...result, written };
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

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_ALLOW_INDEXING='true'$/m);
  assert.match(result.written, /^VERCEL_ENV='preview'$/m);
  assert.doesNotMatch(result.written, /SECRET_KEY/);
});

test("shell syntax in a value stays literal", () => {
  const root = fixture('NEXT_PUBLIC_SITE_URL="$(touch pwned)"\nVERCEL_ENV="preview"\n');
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_SITE_URL='\$\(touch pwned\)'$/m);
});

test("single quotes in a value are escaped, not left to break the file", () => {
  const root = fixture('NEXT_PUBLIC_TAG="it\'s fine"\nVERCEL_ENV="preview"\n');
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_TAG='it'\\''s fine'$/m);
});

test("export prefixes, inline comments and escapes are handled", () => {
  const root = fixture(
    ['export NEXT_PUBLIC_A="x" # trailing', "NEXT_PUBLIC_B=plain # note", 'NEXT_PUBLIC_C="say \\"hi\\""', 'VERCEL_ENV=preview', ""].join("\n"),
  );
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_A='x'$/m);
  assert.match(result.written, /^NEXT_PUBLIC_B='plain'$/m);
  assert.match(result.written, /^NEXT_PUBLIC_C='say "hi"'$/m);
});

test("a multiline value is refused instead of smuggling a following key", () => {
  const root = fixture(
    ['NEXT_PUBLIC_MULTI="first', 'VERCEL_ENV="production"', 'NEXT_PUBLIC_SMUGGLED="yes"', 'last"', 'VERCEL_ENV="preview"', ""].join("\n"),
  );
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /unterminated or spans lines/);
});
test("a preview file that claims production is refused", () => {
  const root = fixture('VERCEL_ENV="production"\nNEXT_PUBLIC_ALLOW_INDEXING="true"\n', "preview");
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /declares VERCEL_ENV="production"/);
});

test("a target outside preview/production is refused before any file is read", () => {
  const root = fixture('VERCEL_ENV="preview"\n', "preview");
  const result = runScript(root, ["../../etc"]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /target must be one of preview, production/);
});

test("a missing pulled env file is exit 2, not an empty pass", () => {
  const root = mkdtempSync(path.join(tmpdir(), "vercel-check-env-"));
  const result = runScript(root, ["production"]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read \.vercel\/\.env\.production\.local/);
});

test("an escaped trailing backslash still closes the value", () => {
  const root = fixture('NEXT_PUBLIC_PATH="C:\\\\temp\\\\"\nVERCEL_ENV="preview"\n');
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_PATH='C:\\temp\\'$/m);
});

test("trailing content after the closing quote is refused", () => {
  const root = fixture('VERCEL_ENV="preview" extra\n');
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /trailing content after the closing quote/);
});

test("a duplicate key is refused instead of silently taking the last value", () => {
  const root = fixture('VERCEL_ENV="preview"\nVERCEL_ENV="production"\n');
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /duplicate key VERCEL_ENV/);
});

test("a backtick-quoted value is refused", () => {
  const root = fixture('VERCEL_ENV="preview"\nNEXT_PUBLIC_X=`multi\nline`\n');
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 2);
  assert.match(result.stderr, /backtick-quoted value for NEXT_PUBLIC_X/);
});

test("an empty unquoted value with a comment is empty, not the comment", () => {
  const root = fixture('NEXT_PUBLIC_FOO= # comment\nVERCEL_ENV="preview"\n');
  const result = runScript(root, ["preview"]);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.written, /^NEXT_PUBLIC_FOO=''$/m);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const located = process.platform === "win32" ? spawnSync("where.exe", ["git.exe"], { encoding: "utf8" }) :
  spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" });

export const git = located.stdout?.split(/\r?\n/).map((line) => line.trim()).find(path.isAbsolute);

export function makeReviewedSourceCheckout(directory, files) {
  assert.ok(git, "Git is required for the fabricated checkout");
  mkdirSync(directory, { recursive: true });
  const config = path.join(directory, ".fixture-no-global-config");
  const run = (...args) => {
    const result = spawnSync(git, args, { cwd: directory, encoding: "utf8",
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
        GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" } });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return result.stdout.trim();
  };
  run("init", "--template=");
  for (const [name, content] of Object.entries({ "src/lib/content/routes.ts": "export const indexableRoutes = [];\n", ...files, "outside-public.txt": "never read" })) {
    const filename = path.join(directory, name);
    mkdirSync(path.dirname(filename), { recursive: true });
    writeFileSync(filename, content);
  }
  run("add", "--all");
  run("-c", "user.name=Preview fixture", "-c", "user.email=preview@test.invalid",
      "-c", "commit.gpgsign=false", "commit", "-m", "Fabricated reviewed public assets");
  const sha = run("rev-parse", "HEAD");
  run("sparse-checkout", "set", "--no-cone", "/public/", "/src/lib/content/routes.ts");
  assert.equal(existsSync(path.join(directory, "outside-public.txt")), false);
  return sha;
}

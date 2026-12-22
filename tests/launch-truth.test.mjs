import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";
import { actionsOutput, checkLaunchTruth, evaluateStaleness } from "../scripts/check-launch-truth.mjs";

const source = await readFile(new URL("../src/lib/content/launch-facts.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { launchTruth, launchFacts } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);
const changelogSource = await readFile(new URL("../src/lib/content/changelog.ts", import.meta.url), "utf8");
const { outputText: changelogOutput } = ts.transpileModule(changelogSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { changelogEntries } = await import(
  `data:text/javascript;base64,${Buffer.from(changelogOutput).toString("base64")}`
);
const now = new Date("2026-03-01T00:30:00Z");
const { repository, release, mcpPackage } = launchTruth.facts;
const endpoints = [repository.apiUrl, release.apiUrl, mcpPackage.registryUrl];
const captureHygieneScript = fileURLToPath(
  new URL("../scripts/check-capture-hygiene.mjs", import.meta.url),
);

test("release facts and newest launch entry share the verified release pair", () => {
  assert.equal(launchTruth.verifiedAt, "2026-12-18");
  assert.equal(release.tag, "v0.2.25");
  assert.equal(release.localSourceVersion, "0.2.25");
  assert.equal(release.linuxX64Sha256, "5bbcf88be828f307d8fbfb0b1e88ef0da5ec90185f2aee1e4012d7def342f76e");
  assert.equal(mcpPackage.version, "0.1.34");
  assert.equal(mcpPackage.engineTag, release.tag);
  assert.equal(changelogEntries[0].title, `Launch facts refreshed for ${release.tag}`);
  assert.match(changelogEntries[0].details, /npm @ledgerful\/mcp-server 0\.1\.34 with its v0\.2\.25 engine pin/);
  assert.match(mcpPackage.note, /ledgerful-mcp-server-0\.1\.34\.tgz wrapper/);
  assert.doesNotMatch(changelogEntries[0].details, /installs the pinned CLI/);
  assert.match(changelogEntries[0].details, /Earlier on December 18, the WinGet catalog listed 0\.2\.24\. After microsoft\/winget-pkgs#510108 merged, the catalog listed Ledgerful\.Ledgerful 0\.2\.25/);
  const previousLaunch = changelogEntries.find((entry) => entry.title === "Launch facts refreshed for v0.2.21");
  assert.ok(previousLaunch);
  assert.match(previousLaunch.details, /Earlier on December 11, 2026, the community winget catalog was measured on 0\.2\.20/);
  assert.match(previousLaunch.details, /#503659 merged, the catalog listed Ledgerful\.Ledgerful 0\.2\.21/);
  assert.match(release.note, /community winget catalog showed Ledgerful\.Ledgerful 0\.2\.25 on 2026-12-18/);
});

test("capture hygiene exempts only the indexed version and still rejects stale engine claims", async () => {
  const root = await mkdtemp(join(tmpdir(), "ledgerful-capture-hygiene-"));
  try {
    await mkdir(join(root, "src", "lib", "content"), { recursive: true });
    await mkdir(join(root, "public", "evidence"), { recursive: true });
    await mkdir(join(root, "scripts"), { recursive: true });
    await writeFile(
      join(root, "src", "lib", "content", "launch-facts.ts"),
      'export const launchTruth = { facts: { release: { localSourceVersion: "0.2.21" } } };\n' +
        'const wingetCatalog = { version: "0.2.20", observedAt: "2026-12-11" };\n',
    );

    const measuredCatalog = spawnSync(process.execPath, [captureHygieneScript], {
      cwd: root,
      encoding: "utf8",
    });
    assert.ifError(measuredCatalog.error);
    assert.equal(measuredCatalog.status, 0, measuredCatalog.stdout + measuredCatalog.stderr);

    await writeFile(join(root, "src", "current-engine-claim.ts"),
      'export const currentVersion = "v0.2.20";\n');
    const staleClaim = spawnSync(process.execPath, [captureHygieneScript], {
      cwd: root,
      encoding: "utf8",
    });
    assert.ifError(staleClaim.error);
    assert.equal(staleClaim.status, 1, staleClaim.stdout + staleClaim.stderr);
    assert.match(staleClaim.stderr, /stale engine version older than launch-facts 0\.2\.21/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function run({ verifiedAt = "2026-03-01", live = false, schemaVersion = 1, replies = {} } = {}) {
  const defaults = {
    [repository.apiUrl]: () => Response.json({ private: false }),
    [release.apiUrl]: () => Response.json({
      tag_name: release.tag,
      assets: release.requiredAssets.map((name) => ({ name })),
    }),
    [mcpPackage.registryUrl]: () => Response.json({
      version: mcpPackage.version,
      ledgerfulEngineTag: mcpPackage.engineTag,
    }),
  };
  const requests = [];
  const warnings = [];
  const errors = [];
  const unexpected = [];
  const code = await checkLaunchTruth({
    launchTruth: { ...launchTruth, verifiedAt, schemaVersion },
    launchFacts,
    now,
    live,
    fetchResponse(url) {
      requests.push(url);
      if (!Object.hasOwn(defaults, url)) {
        unexpected.push(url);
        throw new Error(`Unexpected request to ${url}`);
      }
      return (replies[url] ?? defaults[url])();
    },
    output: { log() {}, warn: (line) => warnings.push(line), error: (line) => errors.push(line) },
  });
  assert.deepEqual(unexpected, []);
  return { code, requests, warnings, errors };
}

test("UTC day boundaries warn at 15 and fail at 31", async () => {
  for (const [date, age, warning, code] of [
    ["2026-02-15", 14, false, 0],
    ["2026-02-14", 15, true, 0],
    ["2026-01-30", 30, true, 0],
    ["2026-01-29", 31, true, 3],
  ]) {
    assert.equal(evaluateStaleness(date, now).ageDays, age);
    const result = await run({ verifiedAt: date });
    assert.equal(result.code, code);
    assert.equal(result.warnings.length > 0, warning);
    assert.deepEqual(result.requests, []);
  }
});

test("stale and invalid dates stop live checks before network", async () => {
  for (const date of ["2026-01-29", "2026-03-02", "2026-3-01", "2026-99-99", "2026-02-30"]) {
    const result = await run({ verifiedAt: date, live: true });
    assert.equal(result.code, 3, date);
    assert.deepEqual(result.requests, []);
    assert.match(result.errors.join("\n"), /STALE/);
    assert.doesNotMatch(result.errors.join("\n"), /DRIFT/);
  }
});

test("live success reaches GitHub and npm", async () => {
  const result = await run({ live: true });
  assert.equal(result.code, 0);
  assert.deepEqual(result.requests, endpoints);
});

test("release and npm mismatches and HTTP 403 are assertions", async () => {
  for (const [url, reply] of [
    [release.apiUrl, () => Response.json({ tag_name: "v0.0.0" })],
    [mcpPackage.registryUrl, () => Response.json({ version: "0.0.0" })],
    [mcpPackage.registryUrl, () => Response.json({
      version: mcpPackage.version,
      ledgerfulEngineTag: "v0.0.0",
    })],
    [repository.apiUrl, () => new Response(null, { status: 403 })],
  ]) {
    const result = await run({ live: true, replies: { [url]: reply } });
    assert.equal(result.code, 1);
    assert.deepEqual(result.requests, endpoints);
  }
  const result = await run({ live: true, schemaVersion: 0 });
  assert.equal(result.code, 1);
  assert.deepEqual(result.requests, []);
});

test("mocked transport failures are UNVERIFIED, including at npm", async () => {
  for (const [url, reply] of [
    [repository.apiUrl, () => { throw new TypeError("Mock DNS failure"); }],
    [mcpPackage.registryUrl, () => new Response(null, { status: 503 })],
  ]) {
    const result = await run({ live: true, replies: { [url]: reply } });
    assert.equal(result.code, 2);
    assert.deepEqual(result.requests, endpoints);
    assert.match(result.warnings.join("\n"), /UNVERIFIED/);
    assert.deepEqual(result.errors, []);
  }
});

test("a source that does not answer cannot hide drift at another", async () => {
  const limited = () => new Response(null, { status: 403, headers: { "x-ratelimit-remaining": "0" } });
  const result = await run({
    live: true,
    replies: {
      [repository.apiUrl]: limited,
      [release.apiUrl]: limited,
      [mcpPackage.registryUrl]: () => Response.json({ version: "0.0.0" }),
    },
  });
  assert.equal(result.code, 1);
  assert.match(result.errors.join("\n"), /MCP package version drifted/);
});

test("an exhausted anonymous rate limit is UNVERIFIED, a real 403 stays DRIFT", async () => {
  const rateLimited = await run({
    live: true,
    replies: {
      [repository.apiUrl]: () =>
        new Response(null, {
          status: 403,
          headers: { "x-ratelimit-remaining": "0" },
        }),
    },
  });
  assert.equal(rateLimited.code, 2);
  assert.match(rateLimited.warnings.join("\n"), /UNVERIFIED/);
  assert.deepEqual(rateLimited.errors, []);

  const forbidden = await run({
    live: true,
    replies: {
      [repository.apiUrl]: () => new Response(null, { status: 403 }),
    },
  });
  assert.equal(forbidden.code, 1);
  assert.match(forbidden.errors.join("\n"), /became unavailable \(HTTP 403\)/);
});

test("workflow reporter emits the category and propagates the checker exit", () => {
  const script = fileURLToPath(new URL("../scripts/report-launch-truth-status.mjs", import.meta.url));
  for (const [code, diagnostic] of [
    [0, /live state matches register/],
    [1, /::error::Launch truth DRIFT/],
    [2, /::(?:warning|error)::Launch truth UNVERIFIED/],
    [3, /::error::Launch truth STALE/],
    [7, /::error::Launch truth checker returned unexpected status 7/],
  ]) {
    for (const event of ["push", "pull_request", "schedule", "workflow_dispatch", ""]) {
      const result = spawnSync(process.execPath, [script, String(code)], {
        encoding: "utf8",
        env: { ...process.env, GITHUB_EVENT_NAME: event },
      });
      assert.ifError(result.error);
      // Only an unanswered request is a warning, and only on a push or pull request.
      const warningOnly = code === 2 && ["push", "pull_request"].includes(event);
      assert.equal(result.status, warningOnly ? 0 : code, `${code} on ${event}`);
      const output = result.stdout + result.stderr;
      assert.match(output, diagnostic);
      assert.equal(output.includes("::warning::"), warningOnly, `${code} on ${event}`);
      if (code !== 1) assert.doesNotMatch(output, /DRIFT/);
    }
  }
});

test("actionsOutput annotates warnings and errors for GitHub Actions", () => {
  const seen = [];
  const out = actionsOutput(
    {
      log: (m) => seen.push(`log:${m}`),
      warn: (m) => seen.push(`warn:${m}`),
      error: (m) => seen.push(`error:${m}`),
    },
    (line) => seen.push(`annotation:${line}`),
  );
  out.log("plain");
  out.warn("baseline older than 14 days");
  out.error("STALE - older than 30 days.\nretry 50%");
  assert.deepEqual(seen, [
    "log:plain",
    "warn:baseline older than 14 days",
    "annotation:::warning::baseline older than 14 days",
    "error:STALE - older than 30 days.\nretry 50%",
    "annotation:::error::STALE - older than 30 days.%0Aretry 50%25",
  ]);
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  demoChapters,
  demoCommand,
  demoNotShown,
  demoPictureNames,
  demoStepNames,
} from "../src/lib/content/demo.ts";
import {
  captureLines,
  engineTagFrom,
  excerpt,
  mcpAgentSummary,
  runDateFrom,
} from "../src/lib/demo-capture.mjs";
import { validateDemoCurrency } from "../scripts/lib/exhibit-currency.mjs";

const dir = new URL("../public/evidence/demo/", import.meta.url);
const bytes = (name) => readFileSync(new URL(name, dir));
const text = (name) => bytes(name).toString("utf8");
const sha256 = (name) => createHash("sha256").update(bytes(name)).digest("hex");
const receipt = JSON.parse(text("receipt.json"));
const captureOf = (name) => receipt.captures.find((entry) => entry.step === name);
const steps = demoChapters.flatMap((chapter) => chapter.steps);

test("the receipt lists exactly the files the page uses, with their digests", () => {
  assert.deepEqual(receipt.captures.map((entry) => entry.step), ["version", ...demoStepNames()]);
  assert.deepEqual(receipt.dashboard.map((entry) => entry.name), demoPictureNames());
  const listed = ["receipt.json"];
  for (const entry of receipt.captures) {
    assert.equal(sha256(entry.file), entry.sha256, entry.file);
    listed.push(entry.file);
    if (entry.stderrFile) {
      assert.equal(sha256(entry.stderrFile), entry.stderrSha256, entry.stderrFile);
      listed.push(entry.stderrFile);
    }
  }
  for (const picture of receipt.dashboard) {
    assert.equal(sha256(picture.file), picture.sha256, picture.file);
    assert.equal(sha256(picture.avif), picture.avifSha256, picture.avif);
    assert.equal(sha256(picture.webp), picture.webpSha256, picture.webp);
    // The PNG header holds the size the page gives the browser.
    assert.equal(bytes(picture.file).readUInt32BE(16), picture.width);
    assert.equal(bytes(picture.file).readUInt32BE(20), picture.height);
    listed.push(picture.file, picture.avif, picture.webp);
  }
  assert.deepEqual(readdirSync(dir).sort(), listed.sort());
});

test("release, date and commands agree between the receipt, the captures and the page", () => {
  assert.equal(receipt.engineTag, engineTagFrom(text("version.txt")));
  assert.equal(receipt.date, runDateFrom(text("verify-chain.txt")));
  assert.match(receipt.runUrl, /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+$/);
  for (const step of steps) {
    const { command } = captureOf(step.name);
    assert.ok(command.startsWith(step.command), `${step.name}: ${command}`);
  }
  // The run is a story: the first check fails and the second passes.
  assert.notEqual(captureOf("verify-fail").exitCode, 0);
  for (const step of steps) {
    if (step.name !== "verify-fail") assert.equal(captureOf(step.name).exitCode, 0, step.name);
  }
});

test("what a sentence relies on is in the output the page shows", () => {
  for (const step of steps) {
    const output = text(captureOf(step.name).file);
    const shown =
      step.view === "mcp"
        ? mcpAgentSummary(output)
        : excerpt(output, step.segments)
            .flatMap((part) => part.lines ?? [])
            .join("\n");
    for (const needle of step.shows) assert.ok(shown.includes(needle), `${step.name}: ${needle}`);
  }
  const ranked = text("hotspots.txt").split("\n").filter((line) => line.includes("src/"));
  assert.match(ranked[0], /src\/pricing\.js/, "hotspots ranks the price file first");
  // Commands the page names in prose.
  assert.ok(text("init.txt").includes("ledgerful web start"));
  assert.ok(captureOf("baseline-compare").command.endsWith("before-change"));
  const goldenPath = readFileSync(new URL("../src/lib/content/golden-path.ts", import.meta.url), "utf8");
  assert.ok(goldenPath.includes(demoCommand));
});

test("cut outputs keep whole lines and count every line left out", () => {
  for (const step of steps) {
    if (step.view === "mcp") continue;
    const lines = captureLines(text(captureOf(step.name).file));
    let at = 0;
    for (const part of excerpt(text(captureOf(step.name).file), step.segments)) {
      if (part.lines) assert.deepEqual(part.lines, lines.slice(at, at + part.lines.length), step.name);
      at += part.lines ? part.lines.length : part.omitted;
    }
    assert.equal(at, lines.length, step.name);
  }
  assert.deepEqual(excerpt("a\nb\nc\nd\n", [{ from: "b", until: "c" }]), [
    { omitted: 1 },
    { lines: ["b"] },
    { omitted: 2 },
  ]);
  assert.throws(() => excerpt("a\n", [{ from: "z" }]), /no line starts with/);
});

test("the sentences repeat no number from an output", () => {
  const prose = [
    ...demoChapters.flatMap((chapter) => [
      chapter.title,
      chapter.intro,
      ...chapter.steps.flatMap((step) => [step.question, step.answer]),
      ...(chapter.pictures ?? []).flatMap((picture) => [picture.title, picture.answer, picture.alt]),
    ]),
    ...demoNotShown.map((item) => item.text),
  ].join(" ");
  // The shop's own rule, and the name of the audit framework.
  const rest = prose.replaceAll("50.00", "").replaceAll("SOC 2", "");
  assert.doesNotMatch(rest, /\d/);
  assert.doesNotMatch(rest, /\b(two|three|four|five|six|seven|eight|nine|ten)\b/i);
  assert.ok(text("verify-fail.txt").includes("50.00"));
  assert.doesNotMatch(prose, /—/);
});

test("a newer release needs a new capture", () => {
  assert.deepEqual(validateDemoCurrency({ releaseTag: "v1.2.3", capturedTag: "v1.2.3" }), []);
  assert.deepEqual(validateDemoCurrency({ releaseTag: "v1.2.3", capturedTag: "v1.3.0" }), []);
  for (const releaseTag of ["v1.2.4", "v1.3.0", "v2.0.0", "v1.2.10"]) {
    assert.match(validateDemoCurrency({ releaseTag, capturedTag: "v1.2.3" }).join(), /requires a new capture/);
  }
  assert.match(validateDemoCurrency({ releaseTag: "v1.2.3" }).join(), /missing/);
});

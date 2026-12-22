import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { searchCaptures } from "../src/lib/content/search.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = path.join(root, "tests", "fixtures", "search-guide");

function captureOutputLines(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const output = [];
  let inOutput = false;
  for (const line of lines) {
    if (line === "--- stdout" || line === "--- stderr") {
      inOutput = true;
      continue;
    }
    if (inOutput) output.push(line);
  }
  if (output.at(-1) === "") output.pop();
  return output;
}

test("search guide fixture copies contain no local absolute paths or email addresses", () => {
  const files = readdirSync(fixtureDir);
  assert.ok(files.length > 0, "tests/fixtures/search-guide has no fixture files");
  for (const name of files) {
    const text = readFileSync(path.join(fixtureDir, name), "utf8");
    assert.doesNotMatch(text, /C:\\dev\\temp/i, name);
    assert.doesNotMatch(text, /C:\\Users\\/i, name);
    assert.doesNotMatch(text, /RyanB/i, name);
    assert.doesNotMatch(text, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, name);
  }
});

test("every displayed output line appears in order in its capture fixture", () => {
  assert.ok(searchCaptures.length > 0, "no search captures exported for the guide");
  const release = readFileSync(path.join(fixtureDir, "captured-release.txt"), "utf8").trim();
  for (const capture of searchCaptures) {
    assert.equal(`ledgerful ${capture.version}`, release, capture.id);
    assert.ok(
      capture.caption.includes(capture.version),
      `${capture.id}: caption must name the capture version ${capture.version}`,
    );
    const fixturePath = path.join(fixtureDir, capture.file);
    const fixture = readFileSync(fixturePath, "utf8");
    // The capture script quoted arguments as JSON, so its header doubles each backslash.
    assert.equal(
      fixture.split(/\r?\n/, 1)[0],
      `$ ${capture.command.replaceAll("\\", "\\\\")}`,
      `${capture.id}: displayed command must be the captured command`,
    );
    const sourceLines = captureOutputLines(fixture);
    const displayedLines = capture.output
      .replace(/\r\n/g, "\n")
      .replace(/\n$/, "")
      .split("\n");
    assert.ok(
      displayedLines.some((line) => line !== "..." && line.trim() !== ""),
      `${capture.id}: a capture must show at least one real output line`,
    );
    // A line may be skipped only where the page shows a "..." cut marker.
    let cursor = 0;
    let cutAllowed = false;
    for (const line of displayedLines) {
      if (line === "...") {
        cutAllowed = true;
        continue;
      }
      const index = cutAllowed ? sourceLines.indexOf(line, cursor) : cursor;
      assert.ok(
        index >= 0 && sourceLines[index] === line,
        `${capture.id}: displayed line missing, out of order or after an unmarked cut in ${capture.file}: ${JSON.stringify(line)}`,
      );
      cursor = index + 1;
      cutAllowed = false;
    }
    assert.ok(
      cutAllowed || sourceLines.slice(cursor).every((line) => line === ""),
      `${capture.id}: output ends early without a cut marker`,
    );
  }
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = path.join(root, "tests", "fixtures", "change-review");
const rawDir = path.join(fixtureDir, "raw");
const sourceDir = path.join(fixtureDir, "fixture");

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

async function listFiles(dir, base = dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(full, base)));
    } else if (entry.isFile()) {
      files.push(path.relative(base, full).replaceAll("\\", "/"));
    }
  }
  return files.sort();
}

async function loadChangeReview() {
  const modulePath = path.join(root, "src", "lib", "content", "change-review.ts");
  const source = await readFile(modulePath, "utf8");
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      resolveJsonModule: true,
    },
  }).outputText;
  const jsonImports = [...transpiled.matchAll(/import\s+(\w+)\s+from\s+"([^"]+\.json)";/g)];
  let rewritten = transpiled;
  for (const [statement, name, relativePath] of jsonImports) {
    const jsonPath = path.resolve(path.dirname(modulePath), relativePath);
    const json = JSON.parse(await readFile(jsonPath, "utf8"));
    rewritten = rewritten.replace(statement, () => `const ${name} = ${JSON.stringify(json)};`);
  }
  assert.doesNotMatch(rewritten, /\bfrom\s+"[^"]+\.json"/);
  return import(`data:text/javascript;base64,${Buffer.from(rewritten).toString("base64")}`);
}

function sourceLines(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

const changeReview = await loadChangeReview();
const receipt = JSON.parse(
  await readFile(path.join(root, "public", "evidence", "invoice-capture.json"), "utf8"),
);

test("fixture copies match the capture digests byte for byte and keep LF", async () => {
  const files = await listFiles(fixtureDir);
  assert.ok(files.length > 0, "tests/fixtures/change-review has no fixture files");
  let rawCount = 0;
  let fixtureCount = 0;
  for (const relative of files) {
    const bytes = await readFile(path.join(fixtureDir, relative));
    assert.ok(!bytes.includes(Buffer.from("\r\n")), `${relative} contains CRLF`);
    const digest = sha256(bytes);
    if (relative.startsWith("raw/")) {
      const name = relative.slice("raw/".length);
      assert.ok(!name.includes("/"), relative);
      const recorded = receipt.rawFiles?.[name];
      assert.ok(recorded, `${relative} is not recorded in receipt.rawFiles`);
      assert.equal(recorded.sha256, digest, `${relative} digest differs from receipt.rawFiles`);
      assert.equal(recorded.size, bytes.length, `${relative} size differs from receipt.rawFiles`);
      rawCount += 1;
    } else if (relative.startsWith("fixture/")) {
      const key = relative.slice("fixture/".length);
      const recorded = receipt.fixture?.files?.[key];
      assert.ok(recorded, `${relative} is not recorded in receipt.fixture.files`);
      assert.equal(recorded, digest, `${relative} digest differs from receipt.fixture.files`);
      fixtureCount += 1;
    } else {
      assert.fail(`unexpected fixture path: ${relative}`);
    }
  }
  assert.ok(rawCount >= 5, `expected raw fixture copies, found ${rawCount}`);
  assert.ok(fixtureCount >= 4, `expected source fixture copies, found ${fixtureCount}`);
});

test("every displayed output line appears in order in its raw fixture copy", async () => {
  assert.ok(changeReview.changeReviewCaptures.length >= 4);
  for (const capture of changeReview.changeReviewCaptures) {
    const fixturePath = path.join(rawDir, capture.file);
    const fixture = await readFile(fixturePath, "utf8");
    const rawLines = sourceLines(fixture);
    const displayedLines = capture.output
      .replace(/\r\n/g, "\n")
      .replace(/\n$/, "")
      .split("\n");
    assert.ok(
      displayedLines.some((line) => line !== "..."),
      `${capture.id}: displayed excerpt has no output lines`,
    );
    for (const line of displayedLines) {
      assert.ok(
        !/[\u2500-\u257F]/.test(line),
        `${capture.id}: displayed line contains box-drawing characters: ${JSON.stringify(line)}`,
      );
    }
    let cursor = 0;
    let cutAllowed = false;
    for (const line of displayedLines) {
      if (line === "...") {
        cutAllowed = true;
        continue;
      }
      const index = cutAllowed ? rawLines.indexOf(line, cursor) : cursor;
      assert.ok(
        index >= 0 && rawLines[index] === line,
        `${capture.id}: displayed line missing, out of order or after an unmarked cut in ${capture.file}: ${JSON.stringify(line)}`,
      );
      cursor = index + 1;
      cutAllowed = false;
    }
    assert.ok(
      cutAllowed || rawLines.slice(cursor).every((line) => line === ""),
      `${capture.id}: output ends early without a cut marker`,
    );
  }
});

test("the displayed unified diff applies to the base fixture copy and equals the child fixture copy", async () => {
  const baseText = await readFile(path.join(sourceDir, "base", "src", "invoice.ts"), "utf8");
  const childText = await readFile(path.join(sourceDir, "child", "src", "invoice.ts"), "utf8");
  const baseLines = sourceLines(baseText);
  const childLines = sourceLines(childText);
  const diffLines = changeReview.changeReviewEdit.diff
    .replace(/\r\n/g, "\n")
    .replace(/\n$/, "")
    .split("\n");

  assert.equal(diffLines[0], "--- a/src/invoice.ts");
  assert.equal(diffLines[1], "+++ b/src/invoice.ts");

  let baseIndex = 0;
  const result = [];
  let index = 2;
  while (index < diffLines.length) {
    const header = diffLines[index];
    index += 1;
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(header);
    assert.ok(match, `bad hunk header: ${header}`);
    const oldStart = Number(match[1]);
    const oldCount = Number(match[2] ?? "1");
    const newStart = Number(match[3]);
    const newCount = Number(match[4] ?? "1");
    if (oldStart > baseIndex + 1) {
      const skipped = baseLines.slice(baseIndex, oldStart - 1);
      result.push(...skipped);
      baseIndex = oldStart - 1;
    }
    assert.equal(oldStart, baseIndex + 1, "hunk does not start at the next base line");
    assert.equal(newStart, result.length + 1, "hunk does not start at the next child line");
    let oldSeen = 0;
    let newSeen = 0;
    while (index < diffLines.length && !diffLines[index].startsWith("@@")) {
      const line = diffLines[index];
      index += 1;
      const prefix = line[0];
      const content = line.slice(1);
      if (prefix === " " || prefix === "-") {
        assert.equal(baseLines[baseIndex], content, `base line mismatch at ${baseIndex + 1}`);
        baseIndex += 1;
        oldSeen += 1;
        if (prefix === " ") {
          result.push(content);
          newSeen += 1;
        }
      } else if (prefix === "+") {
        result.push(content);
        newSeen += 1;
      } else {
        assert.fail(`unexpected diff line: ${line}`);
      }
    }
    assert.equal(oldSeen, oldCount, header);
    assert.equal(newSeen, newCount, header);
  }
  assert.equal(baseIndex, baseLines.length, "diff does not cover the base file");
  assert.deepEqual(result, childLines, "diff result differs from the child fixture copy");

  const added = diffLines
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1));
  assert.ok(added.includes('import { discountFor } from "./discount.ts";'));
  assert.ok(
    added.some((line) =>
      line.startsWith("export function invoiceTotal(lines: Line[], discountPercent: number = 0)"),
    ),
  );
  assert.ok(added.includes("  const discount = discountFor(net, discountPercent);"));
});

test("quoted caller lines appear verbatim in the fixture sources", async () => {
  assert.deepEqual(
    changeReview.changeReviewImpact.reading.calls.map((call) => call.path).sort(),
    ["src/report.ts", "src/server.ts"],
    "the page must quote both callers",
  );
  for (const call of changeReview.changeReviewImpact.reading.calls) {
    const source = await readFile(path.join(sourceDir, "base", call.path), "utf8");
    assert.ok(sourceLines(source).includes(call.line), `${call.path}: call line not found verbatim`);
    assert.ok(call.line.includes("invoiceTotal("), `${call.path}: call line must call invoiceTotal`);
    assert.ok(!call.line.toLowerCase().includes("discount"), `${call.path}: caller passes a discount`);
  }
});

test("displayed commit ids, edge and unknowns match the capture files", async () => {
  const prepare = JSON.parse(await readFile(path.join(rawDir, "prepare.json"), "utf8"));
  const edit = changeReview.changeReviewEdit;
  assert.equal(edit.parentOid, receipt.fixture.parent.oid);
  assert.equal(edit.childOid, receipt.fixture.child.oid);
  assert.equal(edit.parentShort, receipt.fixture.parent.oid.slice(0, 7));
  assert.equal(edit.childShort, receipt.fixture.child.oid.slice(0, 7));
  assert.equal(edit.parentShort, prepare.base.slice(0, 7));
  assert.equal(edit.childShort, prepare.head.slice(0, 7));
  assert.equal(edit.parentShort.length, 7);
  assert.equal(edit.childShort.length, 7);

  const executed = JSON.parse(
    await readFile(path.join(rawDir, "verify-executed.json"), "utf8"),
  );
  const checks = changeReview.changeReviewChecks;
  assert.equal(executed.steps.length, 4);
  assert.deepEqual(
    executed.steps.map((step) => [step.command, step.exitCode, step.status]),
    receipt.verification.executed.steps.map((step) => [step.command, step.exitCode, step.status]),
  );
  assert.equal(
    checks.scope,
    `scope requested: ${executed.scopeRequested}, scope executed: ${executed.scopeExecuted}`,
  );
  assert.ok(!checks.intro.includes("listed above"));
  assert.ok(checks.intro.includes(`${executed.steps.length} commands with exit code 0`));
  assert.ok(checks.intro.includes("executed none"));

  const assurance = executed.executionAssurance;
  assert.equal(checks.unknowns.testCommandEvidence, assurance.testCommandEvidence);
  assert.equal(checks.unknowns.testCasesRun, assurance.testCasesRun);
  assert.equal(checks.unknowns.testCaseCountStatus, assurance.testCaseCountStatus);
  assert.equal(checks.unknowns.selectionCompleteness, assurance.selectionCompleteness);
  assert.equal(checks.unknowns.exclusionsStatus, assurance.exclusionsStatus);
  assert.equal(assurance.testCasesRun, null);
  assert.equal(assurance.testCaseCountStatus, "unavailable");
  assert.equal(assurance.selectionCompleteness, "not-established");
  assert.deepEqual(
    checks.unknowns.unknownKindCommands,
    executed.selectionEvidence.steps
      .filter((step) => step.kind === "unknown")
      .map((step) => step.command),
  );

  const dryRun = JSON.parse(
    await readFile(path.join(rawDir, "verify-dry-run.json"), "utf8"),
  );
  assert.equal(dryRun.executed, false);
  assert.equal(dryRun.executionAssurance.recordedSteps, 0);
  assert.equal(dryRun.executionAssurance.plannedSteps, receipt.verification.dryRun.plannedSteps);
  assert.ok(dryRun.steps.every((step) => step.status === "planned"));

  const compare = JSON.parse(
    await readFile(path.join(rawDir, "baseline-compare.json"), "utf8"),
  );
  const dependencies = changeReview.changeReviewDependencies;
  assert.deepEqual(receipt.comparison.counts, compare.counts);
  assert.deepEqual(
    [compare.counts.added, compare.counts.unchanged, compare.counts.removed],
    [1, 4, 0],
  );
  assert.ok(dependencies.intro.includes(`${compare.counts.added} added`));
  assert.ok(dependencies.intro.includes(`${compare.counts.unchanged} unchanged`));
  assert.equal(compare.counts.worsened, 1);
  assert.ok(dependencies.intro.includes(`${compare.counts.worsened} file pair with more calls`));
  assert.equal(compare.items.length, 2);
  assert.equal(compare.items[1].class, "worsened");
  assert.equal(dependencies.addedEdge.from, compare.items[0].edgeKey.srcPath);
  assert.equal(dependencies.addedEdge.to, compare.items[0].edgeKey.dstPath);
  assert.equal(dependencies.addedEdge.className, compare.items[0].class);
  assert.equal(dependencies.addedEdge.from, receipt.comparison.items[0].srcPath);
  assert.equal(dependencies.addedEdge.to, receipt.comparison.items[0].dstPath);

  const record = changeReview.changeReviewRecord;
  const signaturesText = await readFile(path.join(rawDir, "verify-signatures.txt"), "utf8");
  const summaryLine = record.signaturesCapture.output
    .split("\n")
    .find((line) => line.startsWith("Signature verification summary:"));
  assert.ok(summaryLine, "signature summary line missing from display");
  assert.ok(signaturesText.split("\n").includes(summaryLine));
  assert.equal(Number(/(\d+) valid/.exec(summaryLine)[1]), record.validSignatures);
  assert.equal(record.validSignatures, receipt.signatures.valid);
  assert.equal(record.signatureEntries, receipt.signatures.entries);
  const chainText = (await readFile(path.join(rawDir, "verify-against-export.txt"), "utf8")).trim();
  assert.equal(record.chainCapture.output, chainText);
  assert.equal(Number(/(\d+) linked entries/.exec(chainText)[1]), record.chainEntries);
  assert.equal(record.chainEntries, receipt.export.verifyAgainstExport.entries);

  const receiptCommands = Object.values(receipt.commands).map((entry) =>
    [entry.command, ...entry.argv.slice(1)].join(" "),
  );
  assert.ok(changeReview.changeReviewTry.commands.length >= 6);
  for (const entry of changeReview.changeReviewTry.commands) {
    assert.ok(
      receiptCommands.includes(entry.command),
      `try command does not appear in the capture: ${entry.command}`,
    );
    assert.ok(entry.explanation.length > 0 && !entry.explanation.includes("\n"), entry.command);
  }
});

test("version mentions come from the capture, not typed literals in the page or data file", async () => {
  const versionNumber = receipt.release.tag.replace(/^v/, "");
  const buildSha = receipt.version.match(/\(([0-9a-f]+)\)/)?.[1];
  assert.ok(versionNumber && buildSha);
  for (const relative of [
    "src/lib/content/change-review.ts",
    "src/app/docs/change-review/page.tsx",
  ]) {
    const source = await readFile(path.join(root, relative), "utf8");
    assert.ok(!source.includes(versionNumber), `${relative} types the capture version number`);
    assert.ok(!source.includes(buildSha), `${relative} types the capture build SHA`);
  }
  assert.equal(changeReview.captureVersion, receipt.version);
  assert.equal(changeReview.captureTag, receipt.release.tag);
});

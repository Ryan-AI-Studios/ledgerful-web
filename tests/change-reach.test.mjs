import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const React = require("react");
const ReactDOMServer = require("react-dom/server");

const read = (relativePath) =>
  readFileSync(path.join(root, relativePath), "utf8").replace(/\r\n/g, "\n");

// Transpiles one TS or TSX file and runs it with the given module overrides.
function load(relativePath, modules = {}) {
  const output = ts.transpileModule(read(relativePath), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const localRequire = (specifier) => modules[specifier] ?? require(specifier);
  new Function("require", "module", "exports", output)(localRequire, mod, mod.exports);
  return mod.exports;
}

const content = load("src/lib/content/change-reach.ts");
const { changeReach } = content;
const { edited, callers, tests, route, check } = changeReach;
const scan = read("public/evidence/scan-impact.txt");
const FIXTURE = "tests/fixtures/change-review/fixture";

test("the typed line and its neighbours are the recorded edit inside invoiceTotal", () => {
  const child = read(`${FIXTURE}/child/${edited.path}`);
  const start = child.indexOf(`export function ${edited.name}(`);
  assert.ok(start >= 0, "the edited function is missing");
  const body = child.slice(start, child.indexOf("\n}", start));
  assert.ok(
    body.includes(`\n${[...edited.before, edited.added, edited.after].join("\n")}\n`),
    "the four lines must stand together inside the function",
  );
  const base = read(`${FIXTURE}/base/${edited.path}`);
  assert.ok(!base.split("\n").includes(edited.added), "the added line must be new");
});

test("the callers and tests are exactly the recorded hop 1 callers of the edited function", () => {
  const recorded = [...scan.matchAll(/- hop\d+ (\w+)@(\S+) → (\w+)/g)]
    .filter(([line, , , target]) => line.startsWith("- hop1 ") && target === edited.name)
    .map(([, name, file]) => `${name}@${file}`);
  const shown = [
    ...callers.map(({ name, path: file }) => `${name}@${file}`),
    ...tests.names.map((name) => `${name}@${tests.path}`),
  ];
  assert.deepEqual(recorded.toSorted(), shown.toSorted());
});

test("the route is the one recorded affected flow and the first caller handles it", () => {
  const start = scan.indexOf("Affected HTTP flows");
  assert.ok(start >= 0, "the affected flows section is missing");
  const flows = [...scan.slice(start).matchAll(/^\s*- ([A-Z]+ \S+)\s+\[\w+\]\s+\((\w+)\)/gm)]
    .map(([, flow, handler]) => [flow, handler]);
  assert.deepEqual(flows, [[route, callers[0].name]]);
});

test("the check is recorded as passed with exit code 0", () => {
  const report = JSON.parse(read("public/evidence/verify-executed.json"));
  const steps = report.steps.filter((step) => step.command === check);
  assert.equal(steps.length, 1);
  assert.equal(steps[0].status, "pass");
  assert.equal(steps[0].exitCode, 0);
  // Why no line leads from the tests to this check, and why the caption says so.
  assert.equal(report.executionAssurance.testCasesRun, null);
  assert.equal(report.executionAssurance.testCommandEvidence, "unknown");
});

test("the server renders the finished figure with both drawings and a caption naming every fact", () => {
  const { ChangeReach } = load("src/components/change-reach.tsx", {
    "@/lib/content/change-reach": content,
    "next/link": {
      __esModule: true,
      default: ({ href, children, ...rest }) =>
        React.createElement("a", { href, ...rest }, children),
    },
  });
  const html = ReactDOMServer.renderToStaticMarkup(React.createElement(ChangeReach));

  assert.match(html, /<figure[^>]*data-stage="still"/);
  assert.doesNotMatch(html, /data-motion/);
  const drawing = html.match(/<div class="reach-drawing" aria-hidden="true">(.*)<\/div><figcaption/s);
  assert.ok(drawing, "the drawing must be hidden from assistive technology");
  assert.match(drawing[1], /class="reach-svg reach-svg--wide"/);
  assert.match(drawing[1], /class="reach-svg reach-svg--narrow"/);
  assert.equal(html.match(/<svg[^>]*class="reach-svg /g).length, 2);
  assert.doesNotMatch(html, /\sstyle=/);

  const caption = html
    .match(/<figcaption[^>]*>(.*)<\/figcaption>/s)[1]
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ");
  for (const fact of [
    callers[0].name,
    callers[1].name,
    `${tests.names.length} tests`,
    edited.name,
    route,
    `${check} also passed on this change; the record does not say which tests it ran`,
  ]) {
    assert.ok(caption.includes(fact), `the caption must name ${fact}`);
  }
  assert.match(html, /href="\/docs\/change-review"/);
});

// Splits the style sheet at the one block that may hold motion for the figure.
function splitMotionBlock(css) {
  const header = "@media screen and (prefers-reduced-motion: no-preference) {";
  let inside = "";
  let outside = css;
  let at = outside.indexOf(header);
  while (at >= 0) {
    let depth = 0;
    let end = at + header.length - 1;
    do {
      if (outside[end] === "{") depth += 1;
      if (outside[end] === "}") depth -= 1;
      end += 1;
    } while (depth > 0 && end < outside.length);
    inside += outside.slice(at, end);
    outside = outside.slice(0, at) + outside.slice(end);
    at = outside.indexOf(header);
  }
  return { inside, outside };
}

test("the figure moves only on screen without reduced motion, ends within 5 s and never repeats in CSS", () => {
  const sheet = read("src/app/globals.css");
  const from = sheet.indexOf("/* 0848");
  assert.ok(from >= 0, "the 0848 block is missing");
  const next = sheet.indexOf("\n/* 0", from + 1);
  assert.doesNotMatch(sheet.slice(from, next < 0 ? undefined : next), /\binfinite\b/);
  const css = sheet.replace(/\/\*.*?\*\//gs, "");
  // The component holds "waiting" this long before each play.
  const wait = read("src/components/change-reach.tsx").match(/const WAIT_MS = (\d+);/);
  assert.ok(wait, "WAIT_MS is missing");
  const waitSeconds = Number(wait[1]) / 1000;
  const lags = [...css.matchAll(/--reach-lag:\s*([\d.]+)s/g)].map(([, lag]) => Number(lag));
  assert.equal(lags.length, 2);
  const { inside, outside } = splitMotionBlock(css);
  assert.doesNotMatch(outside, /data-stage="(waiting|playing)"/);
  assert.doesNotMatch(outside, /animation[^;{}]*:[^;{}]*reach-/);

  const playing = [...inside.matchAll(/([^{}]*data-stage="playing"[^{}]*)\{([^{}]*)\}/g)];
  assert.equal(playing.length, 6);
  for (const [, selector, body] of playing) {
    const value = body.match(/^\s*animation:\s*([^;]+);\s*$/)?.[1];
    assert.ok(value, `${selector.trim()} must hold one animation shorthand`);
    assert.doesNotMatch(value, /,\s*reach-/);
    const plain = value
      .replace(/calc\(([\d.]+s) \+ var\(--reach-lag, 0s\)\)/, "$1")
      .replace(/(steps|cubic-bezier)\([^)]*\)/g, "");
    const lag = value.includes("--reach-lag") ? Math.max(...lags) : 0;
    const times = [...plain.matchAll(/(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g)]
      .map(([, amount, unit]) => Number(amount) / (unit === "ms" ? 1000 : 1));
    assert.equal(times.length, 2, `${selector.trim()} needs a duration and a delay`);
    assert.doesNotMatch(plain, /(^|\s)[\d.]+(\s|$)/, `${selector.trim()} must play once`);
    assert.ok(
      waitSeconds + times[0] + times[1] + lag <= 5,
      `${selector.trim()} ends after 5 s`,
    );
  }
});

/**
 * check-capability-coverage.mjs
 *
 * Reads the built HTML under .next/server/app, the released capability
 * snapshot, the coverage decisions, launch-facts.ts, product-tasks.ts, the
 * GitHub Action pins and the invoice capture. Runs the pure coverage check and
 * exits 1 with the failures, or prints one summary line with counts per
 * decision.
 *
 * `--sources <engine checkout>` additionally reads every source decision with
 * `git show <engineCommit>:<path>` (an argument array, no shell) and checks
 * that its text is on the recorded lines. That option is for the manual
 * refresh only.
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkCapabilityCoverage } from "./lib/capability-coverage.mjs";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const DECISION_ORDER = ["product", "guide", "reference", "deferred", "excluded"];
const SOURCE_LINES_RE = /^(.*)#L(\d+)(?:-L(\d+))?$/;

function routeFromHtmlRelativePath(relativePath) {
  let route = relativePath.replaceAll("\\", "/").replace(/\.html$/, "");
  if (route === "index") return "/";
  if (route.endsWith("/index")) route = route.slice(0, -"/index".length);
  return `/${route}`;
}

async function collectBuiltPages(serverAppDir) {
  const pages = new Map();
  if (!existsSync(serverAppDir)) return pages;
  async function walk(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && entry.name.endsWith(".html")) {
        const relative = path.relative(serverAppDir, full);
        const route = routeFromHtmlRelativePath(relative);
        if (route.startsWith("/ledger/")) continue;
        pages.set(route, await readFile(full, "utf8"));
      }
    }
  }
  await walk(serverAppDir);
  return pages;
}

async function transpileTypeScript(source) {
  try {
    const imported = await import("typescript");
    const ts = imported.default ?? imported;
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        resolveJsonModule: true,
      },
    });
    return compiled.outputText;
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
  }
  const { stripTypeScriptTypes } = await import("node:module");
  return stripTypeScriptTypes(source, { mode: "transform" });
}

async function resolveRelativeModule(moduleDir, specifier) {
  const base = path.resolve(moduleDir, specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.mjs`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
    path.join(base, "index.js"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not resolve module ${specifier} from ${moduleDir}`);
}

async function loadModuleUrl(absolutePath, cache) {
  if (cache.has(absolutePath)) return cache.get(absolutePath);
  if (absolutePath.endsWith(".json")) {
    const json = JSON.parse(await readFile(absolutePath, "utf8"));
    const url = `data:text/javascript;base64,${Buffer.from(
      `export default ${JSON.stringify(json)};`,
    ).toString("base64")}`;
    cache.set(absolutePath, url);
    return url;
  }
  const source = await readFile(absolutePath, "utf8");
  let rewritten = await transpileTypeScript(source);
  const importPattern = /(\bfrom\s+)(["'])([^"']+)\2/g;
  const specifiers = new Set();
  for (const match of rewritten.matchAll(importPattern)) specifiers.add(match[3]);
  const replacements = new Map();
  for (const specifier of specifiers) {
    if (!specifier.startsWith(".")) continue;
    const resolved = await resolveRelativeModule(path.dirname(absolutePath), specifier);
    replacements.set(specifier, await loadModuleUrl(resolved, cache));
  }
  rewritten = rewritten.replace(importPattern, (whole, prefix, quote, specifier) => {
    if (!replacements.has(specifier)) return whole;
    return `${prefix}${quote}${replacements.get(specifier)}${quote}`;
  });
  if (/\bfrom\s+["']\.{1,2}\//.test(rewritten)) {
    throw new Error(`Unrewritten relative import in ${absolutePath}`);
  }
  const url = `data:text/javascript;base64,${Buffer.from(rewritten).toString("base64")}`;
  cache.set(absolutePath, url);
  return url;
}

async function loadTypeScriptModule(root, relativePath, cache) {
  const absolutePath = path.resolve(root, relativePath);
  const url = await loadModuleUrl(absolutePath, cache ?? new Map());
  return import(url);
}

export async function loadSiteFacts(root) {
  const launchModule = await loadTypeScriptModule(root, "src/lib/content/launch-facts.ts");
  const facts = launchModule.launchTruth?.facts;
  const capture = JSON.parse(
    await readFile(path.join(root, "public", "evidence", "invoice-capture.json"), "utf8"),
  );
  const docsSource = await readFile(
    path.join(root, "src", "lib", "content", "docs-pages.ts"),
    "utf8",
  );
  const guideSource = await readFile(
    path.join(root, "src", "app", "docs", "github-action", "page.tsx"),
    "utf8",
  );
  const actionPins = [];
  const docsPin = docsSource.match(/action\.yml at ([0-9a-f]{40})/)?.[1] ?? null;
  actionPins.push(docsPin);
  const guidePins = [
    ...guideSource.matchAll(/ledgerful-action@([0-9a-f]{40})/g),
  ].map((match) => match[1]);
  if (guidePins.length === 0) actionPins.push(null);
  for (const pin of guidePins) {
    if (!actionPins.includes(pin)) actionPins.push(pin);
  }
  return {
    engineTag: facts?.release?.tag ?? null,
    mcpPackageVersion: facts?.mcpPackage?.version ?? null,
    mcpEngineTag: facts?.mcpPackage?.engineTag ?? null,
    actionPins,
    capturedReleaseTag: capture?.release?.tag ?? null,
    engineCommit: capture?.release?.commit ?? null,
    frontendCommit: capture?.release?.frontend ?? null,
  };
}

export async function loadProductEntries(root) {
  const contentModule = await loadTypeScriptModule(root, "src/lib/content/product-tasks.ts");
  return (contentModule.productGroups ?? []).flatMap((group) => group.entries ?? []);
}

export function verifyDecisionSources({
  released,
  decisions,
  sourcesRoot,
  execFile = execFileSync,
}) {
  const failures = [];
  const { engineTag, engineCommit, frontendCommit } = released?.release ?? {};
  const options = {
    cwd: sourcesRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  };
  const readPin = (args) => {
    try {
      return String(execFile("git", args, options)).trim();
    } catch {
      return null;
    }
  };
  if (readPin(["rev-parse", "--verify", `${engineTag}^{commit}`]) !== engineCommit) {
    failures.push(`engineCommit is not the commit of ${engineTag} in the engine checkout.`);
  }
  if (readPin(["show", `${engineCommit}:.github/frontend-pin.sha`]) !== frontendCommit) {
    failures.push(`frontendCommit is not the dashboard pin of ${engineTag}.`);
  }
  for (const decision of decisions?.decisions ?? []) {
    if (!decision || typeof decision.source !== "string" || decision.source.trim() === "") {
      continue;
    }
    const id = typeof decision.id === "string" && decision.id ? decision.id : "(missing id)";
    const parsed = SOURCE_LINES_RE.exec(decision.source);
    const sourcePath = parsed ? parsed[1] : decision.source;
    const startLine = parsed ? Number(parsed[2]) : null;
    const endLine = parsed ? (parsed[3] ? Number(parsed[3]) : Number(parsed[2])) : null;
    if (
      parsed &&
      (!Number.isInteger(startLine) || !Number.isInteger(endLine) || endLine < startLine)
    ) {
      failures.push(`${id}: source "${decision.source}" has an invalid line range.`);
      continue;
    }
    let output;
    try {
      output = execFile("git", ["show", `${engineCommit}:${sourcePath}`], options);
    } catch {
      failures.push(`${id}: could not read ${decision.source} from the engine checkout.`);
      continue;
    }
    const lines = String(output).split(/\r?\n/);
    const selected = parsed ? lines.slice(startLine - 1, endLine).join("\n") : String(output);
    if (typeof decision.shows === "string" && !selected.includes(decision.shows)) {
      failures.push(`${id}: "${decision.shows}" is not in ${decision.source}.`);
    }
  }
  return [...new Set(failures)].sort();
}

export async function runCapabilityCoverageCheck(root = DEFAULT_ROOT, options = {}) {
  const serverAppDir = path.join(root, ".next", "server", "app");
  const pages = await collectBuiltPages(serverAppDir);
  if (pages.size === 0) {
    return {
      ok: false,
      failures: ["No built pages found under .next/server/app. Run `npm run build` first."],
      summary: null,
      released: null,
      decisions: null,
    };
  }
  const released = JSON.parse(
    await readFile(path.join(root, "scripts", "data", "released-capabilities.json"), "utf8"),
  );
  const decisions = JSON.parse(
    await readFile(path.join(root, "scripts", "data", "capability-decisions.json"), "utf8"),
  );
  const facts = await loadSiteFacts(root);
  const productEntries = await loadProductEntries(root);
  const failures = checkCapabilityCoverage({
    released,
    decisions,
    facts,
    pages,
    productEntries,
  });
  if (options.sourcesRoot) {
    failures.push(
      ...verifyDecisionSources({
        released,
        decisions,
        sourcesRoot: options.sourcesRoot,
        execFile: options.execFile,
      }),
    );
  }
  const stableFailures = [...new Set(failures)].sort();
  return {
    ok: stableFailures.length === 0,
    failures: stableFailures,
    summary: summarize(released, decisions),
    released,
    decisions,
  };
}

function summarize(released, decisions) {
  const counts = new Map();
  for (const decision of decisions?.decisions ?? []) {
    const kind = decision?.decision;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const parts = DECISION_ORDER.map((kind) => `${counts.get(kind) ?? 0} ${kind}`);
  const capabilityCount = Array.isArray(released?.capabilities)
    ? released.capabilities.length
    : 0;
  return `check-capability-coverage: passed (${capabilityCount} capabilities: ${parts.join(", ")}) ✓`;
}

async function main() {
  let outcome;
  try {
    const args = process.argv.slice(2);
    if (args.length !== 0 && (args.length !== 2 || args[0] !== "--sources")) {
      throw new Error("usage: check-capability-coverage.mjs [--sources <engine checkout>]");
    }
    const sourcesRoot = args.length === 0 ? null : path.resolve(args[1]);
    outcome = await runCapabilityCoverageCheck(DEFAULT_ROOT, { sourcesRoot });
  } catch (error) {
    console.error(
      `check-capability-coverage: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }

  if (!outcome.ok) {
    console.error("\ncheck-capability-coverage: failed");
    for (const failure of outcome.failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(outcome.summary);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}

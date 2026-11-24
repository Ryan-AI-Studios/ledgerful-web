import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { parse } from "parse5";
import { nativeAdapterSelected, nativePackageDir, readBuildHtmlInventory, verifyDeploymentArtifacts } from "./lib/deployment-artifacts.mjs";

const root = process.cwd();
const hashDirectory = path.join(root, ".csp");
const hashFile = path.join(hashDirectory, "csp-script-hashes.json");

const packageDir = nativeAdapterSelected() ? nativePackageDir : undefined;
const expectedBuildId = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "ledgerful-local-build";

async function runNextBuild() {
  if (packageDir) {
    // Require this pass to emit the package, including when a build cache was restored.
    const distInfo = await lstat(".next").catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (distInfo && !distInfo.isDirectory()) throw new Error("Expected a regular Next output directory");
    await rm(packageDir, { recursive: true, force: true });
  }
  const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
  // --webpack is pinned because vercel build fails with Turbopack output ("Unable to find lambda
  // for route"). The parse5-based CSP extractor is Turbopack-compatible, but Vercel's build
  // adapter is not. Revisit when Vercel supports Turbopack output for this Next.js version.
  const result = spawnSync(process.execPath, [nextBin, "build", "--webpack"], {
    cwd: root,
    env: process.env,
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function inlineScripts(html) {
  const scripts = [];
  const nodes = [parse(html)];
  while (nodes.length > 0) {
    const node = nodes.pop();
    if (node.childNodes) nodes.push(...node.childNodes);
    if (node.tagName !== "script" || node.attrs?.some((attr) => attr.name === "src")) continue;
    const script = (node.childNodes ?? [])
      .filter((child) => child.nodeName === "#text")
      .map((child) => child.value)
      .join("");
    if (script) scripts.push(script);
  }
  return scripts;
}

async function emittedInlineScriptHashes() {
  const routes = {};
  for (const [route, file] of await readBuildHtmlInventory(expectedBuildId)) {
    const hashes = new Set();
    const html = await readFile(file, "utf8");
    for (const script of inlineScripts(html)) {
      const digest = createHash("sha256").update(script).digest("base64");
      hashes.add(`sha256-${digest}`);
    }
    if (!hashes.size) throw new Error(`${route} emitted no inline scripts for CSP verification.`);
    routes[route] = [...hashes].sort();
  }
  return Object.fromEntries(Object.entries(routes).sort(([a], [b]) => a.localeCompare(b)));
}

async function currentHashes() {
  try {
    return JSON.parse(await readFile(hashFile, "utf8"));
  } catch {
    return {};
  }
}

await mkdir(hashDirectory, { recursive: true });
await runNextBuild();

const previous = await currentHashes();
const generated = await emittedInlineScriptHashes();
if (JSON.stringify(previous) !== JSON.stringify(generated)) {
  await writeFile(hashFile, `${JSON.stringify(generated, null, 2)}\n`, "utf8");
  console.log(`Updated generated CSP hashes for ${Object.keys(generated).length} routes; rebuilding headers.`);
  await runNextBuild();

  const verified = await emittedInlineScriptHashes();
  if (JSON.stringify(generated) !== JSON.stringify(verified)) {
    throw new Error("Inline script hashes changed across deterministic production builds.");
  }
}

const { routeCount } = await verifyDeploymentArtifacts(expectedBuildId, packageDir);
const hashCount = new Set(Object.values(generated).flat()).size;
console.log(`Verified ${hashCount} unique generated CSP hashes across ${routeCount} emitted ${packageDir ? "native package" : "Next"} routes.`);

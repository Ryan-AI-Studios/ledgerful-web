import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { inspectDocument } from "./deployment-document.mjs";
import { sha256File } from "./deployment-manifest.mjs";

const verifierHtml = "ledger/verifier.html";
const publicDocuments = [verifierHtml, "ledger/verifier.css", "ledger/verifier.js", "error-500.css"];
const errorHtml = new Set(["404.html", "500.html"]);
const errorFlight = new Set(["404.rsc.json", "500.rsc.json",
  "404.segments/_tree.segment.rsc.json", "500.segments/_tree.segment.rsc.json"]);
const generatedNotFound = "_next/static/not-found.txt";
const generatedAssetSuffixes = new Map([["chunks", ".js"], ["css", ".css"], ["media", ".woff2"]]);
const verifierOrigin = "https://artifact.invalid/ledger/verifier.html";
const decoder = new TextDecoder("utf-8", { fatal: true });
const maxAssetBytes = 1024 ** 3;
const maxDocumentBytes = 32 * 1024 * 1024;

function requireStatic(condition, message) {
  if (!condition) throw new Error(message);
}

async function* regularFiles(directory, parent = "") {
  requireStatic((await lstat(directory)).isDirectory(), "Expected a real static directory: " + directory);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = parent ? parent + "/" + entry.name : entry.name;
    const filename = path.join(directory, entry.name);
    requireStatic(!/[\\%?#\u0000-\u001f\u007f]/u.test(entry.name), "Ambiguous static path: " + relative);
    if (entry.isDirectory()) {
      yield* regularFiles(filename, relative);
    } else {
      requireStatic(entry.isFile(), "Expected a regular static file: " + relative);
      yield [relative, filename];
    }
  }
}

async function fileSize(filename, limit = maxAssetBytes) {
  const info = await lstat(filename);
  requireStatic(info.isFile() && info.size <= limit, "Expected a bounded regular static file: " + filename);
  return info.size;
}

async function readDocument(filename) {
  await fileSize(filename, maxDocumentBytes);
  return inspectDocument(decoder.decode(await readFile(filename)));
}

export async function verifyReviewedPreviewStatic(staticRoot, publicRoot, routes, expectedSha) {
  requireStatic(typeof publicRoot === "string" && path.isAbsolute(publicRoot),
    "Expected the independent reviewed public source directory");
  const matches = new Set(["/404", "/500", ...Array.from(routes, (route) => route.toLowerCase())]);
  const publicFiles = new Map();
  const canonicalPaths = new Set();
  for await (const [relative, filename] of regularFiles(publicRoot)) {
    const canonical = relative.toLowerCase();
    requireStatic(!canonicalPaths.has(canonical), "Ambiguous reviewed public path: " + relative);
    canonicalPaths.add(canonical);
    requireStatic(canonical !== "_next" && !canonical.startsWith("_next/") &&
      !errorHtml.has(canonical) && !errorFlight.has(canonical),
    "Reviewed public path conflicts with generated output: " + relative);
    publicFiles.set(relative, filename);
  }
  requireStatic(publicDocuments.every((name) => publicFiles.has(name)), "Required reviewed public assets are missing");

  const generatedBuildFiles = new Set(["_buildManifest.js", "_ssgManifest.js"]
    .map((file) => `_next/static/${expectedSha}/${file}`));
  const observed = new Set();
  for await (const [relative, filename] of regularFiles(staticRoot)) {
    const canonical = relative.toLowerCase();
    requireStatic(!observed.has(canonical) && !matches.has("/" + canonical),
      "Static path competes with an admitted route: " + relative);
    observed.add(canonical);
    requireStatic(!/\.html$/i.test(relative) || errorHtml.has(relative) || relative === verifierHtml,
      "Unexpected static HTML document: " + relative);
    if (errorHtml.has(relative)) continue;
    if (relative === generatedNotFound) {
      requireStatic(await fileSize(filename, 9) === 9 && (await readFile(filename)).equals(Buffer.from("Not Found")),
        "Generated text fallback differs from the protected route contract");
      continue;
    }
    if (relative.startsWith("_next/")) {
      const [, scope, category, ...parts] = relative.split("/");
      requireStatic(relative === "_next/__private/trace" || generatedBuildFiles.has(relative) ||
        (scope === "static" && parts.length > 0 && generatedAssetSuffixes.get(category) === path.posix.extname(relative)),
      `Unexpected generated static asset: ${relative}`);
      continue;
    }
    if (errorFlight.has(relative)) {
      requireStatic(await fileSize(filename, 2) === 2 && (await readFile(filename)).equals(Buffer.from("{}")),
        "Unexpected generated error metadata: " + relative);
      continue;
    }
    const reviewed = publicFiles.get(relative);
    requireStatic(reviewed !== undefined && await fileSize(filename) === await fileSize(reviewed) &&
      sha256File(filename) === sha256File(reviewed), "Frozen public asset differs from reviewed source: " + relative);
    publicFiles.delete(relative);
  }
  requireStatic(publicFiles.size === 0 && [...errorHtml, ...errorFlight, generatedNotFound,
    ...generatedBuildFiles].every((name) => observed.has(name.toLowerCase())),
    "Frozen Preview is missing reviewed or generated static assets");

  const document = await readDocument(path.join(staticRoot, verifierHtml));
  requireStatic(document.inlineHashes.length === 0 && document.externalScripts.length === 1 &&
    new URL(document.externalScripts[0], verifierOrigin).href === "https://artifact.invalid/ledger/verifier.js" &&
    document.stylesheets.length === 1 && document.stylesheets[0] === "verifier.css" &&
    document.inlineStyles.elements === 0 && Object.keys(document.inlineStyles.attributesByElement).length === 0,
  "Static verifier must use its paired external script and stylesheet");
  const globalError = await readDocument(path.join(staticRoot, "500.html"));
  requireStatic(globalError.stylesheets.filter((value) => value === "/error-500.css").length === 1,
    "Global error document must use the reviewed error stylesheet");
  return document;
}

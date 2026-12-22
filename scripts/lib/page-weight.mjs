/**
 * Pure page-weight helpers for the pull request script budget check.
 *
 * The functions take HTML and file bytes directly so the tests need no build.
 * The command line wrapper in scripts/check-page-weight.mjs reads the build
 * output and the limits in scripts/data/page-weight.json.
 */
import { gzipSync } from "node:zlib";
import { parse } from "parse5";

export const DEFAULT_COMPRESSION = "gzip-9";

export function compressedSize(content, compression = DEFAULT_COMPRESSION) {
  const bytes = Buffer.isBuffer(content)
    ? content
    : typeof content === "string"
      ? Buffer.from(content, "utf8")
      : Buffer.from(content);
  if (compression === "gzip-9") {
    return gzipSync(bytes, { level: 9 }).length;
  }
  throw new Error(`Unsupported compression setting: ${compression}`);
}

function attributesOf(node) {
  const map = new Map();
  for (const attribute of node.attrs ?? []) map.set(attribute.name, attribute.value);
  return map;
}

/**
 * Return each distinct initial script URL in document order.
 * Inline scripts, JSON-LD and prefetch links do not appear here.
 */
export function extractInitialScriptUrls(html) {
  const document = parse(typeof html === "string" ? html : "");
  const urls = [];
  const seen = new Set();
  const stack = [document];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;
    if (node.tagName === "script") {
      const attributes = attributesOf(node);
      const src = attributes.get("src")?.trim();
      if (src && !seen.has(src)) {
        seen.add(src);
        urls.push(src);
      }
    }
    const children = node.childNodes ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push(children[index]);
    }
  }
  return urls;
}

/**
 * Map a same-origin Next.js static URL to its path below .next/static.
 * Returns null for URLs this check cannot resolve inside the build output.
 */
export function scriptPathBelowStatic(src) {
  if (typeof src !== "string") return null;
  const buildOrigin = "http://127.0.0.1";
  let pathname;
  try {
    const url = new URL(src, buildOrigin);
    if (url.origin !== buildOrigin) return null;
    pathname = url.pathname;
  } catch {
    return null;
  }
  const prefix = "/_next/static/";
  if (!pathname.startsWith(prefix)) return null;
  let relative;
  try {
    relative = decodeURIComponent(pathname.slice(prefix.length));
  } catch {
    return null;
  }
  if (!relative || /[\\\0]/.test(relative) || relative.startsWith("/") || relative.split("/").includes("..")) {
    return null;
  }
  return relative;
}

/**
 * Measure one page's initial scripts.
 * scriptFiles maps a URL or its /_next/static relative path to file bytes.
 */
export function measurePageScriptWeight({
  html,
  scriptFiles = new Map(),
  compression = DEFAULT_COMPRESSION,
}) {
  const scriptUrls = extractInitialScriptUrls(html);
  const scripts = [];
  const missing = [];
  const counted = new Set();
  let totalBytes = 0;
  for (const url of scriptUrls) {
    const relativePath = scriptPathBelowStatic(url);
    // Two URLs that differ only in their query load the same file.
    if (relativePath !== null && counted.has(relativePath)) continue;
    counted.add(relativePath);
    let content;
    if (relativePath !== null) {
      content = scriptFiles.get(url);
      if (content === undefined) content = scriptFiles.get(relativePath);
    }
    if (content === undefined || content === null) {
      missing.push(url);
      continue;
    }
    const bytes = compressedSize(content, compression);
    scripts.push({ url, relativePath, compressedBytes: bytes });
    totalBytes += bytes;
  }
  return { scriptUrls, scripts, totalBytes, missing };
}

function entriesFrom(input) {
  if (input instanceof Map) return [...input.entries()];
  if (Array.isArray(input)) {
    return input.map((entry) => [entry.route ?? entry.page, entry]);
  }
  return Object.entries(input ?? {});
}

/**
 * Evaluate every listed page against its recorded limit.
 * limits maps a route to a byte limit or null. A page without a limit is an
 * error, unless requireLimits is false because another build is only being
 * measured. A missing page or script file is always an error.
 */
export function evaluatePageWeights({
  pages,
  limits,
  scriptFiles = new Map(),
  compression = DEFAULT_COMPRESSION,
  requireLimits = true,
}) {
  const htmlByRoute = new Map();
  const rawPages = pages instanceof Map ? [...pages.entries()] : entriesFrom(pages);
  for (const [route, value] of rawPages) {
    if (typeof value === "string") htmlByRoute.set(route, value);
    else if (value && typeof value.html === "string") htmlByRoute.set(route, value.html);
  }

  const limitEntries =
    limits instanceof Map
      ? [...limits.entries()]
      : Array.isArray(limits)
        ? limits.map((entry) => [entry.route ?? entry.page, entry.limitBytes ?? entry.limit])
        : Object.entries(limits ?? {}).map(([route, value]) => [
            route,
            value && typeof value === "object" ? value.limitBytes ?? value.limit : value,
          ]);

  const results = [];
  const errors = [];

  for (const [route, rawLimit] of limitEntries) {
    const limit = rawLimit === undefined ? null : rawLimit;
    if (limit !== null && (!Number.isFinite(limit) || limit < 0)) {
      errors.push(`${route}: limit must be a non-negative number of bytes or null`);
      results.push({
        route,
        status: "invalid limit",
        totalBytes: null,
        limitBytes: limit,
        scripts: [],
        message: `${route}: invalid limit ${String(limit)}`,
      });
      continue;
    }

    if (!htmlByRoute.has(route)) {
      const message = `${route}: page is missing from the build output.`;
      errors.push(message);
      results.push({
        route,
        status: "missing page",
        totalBytes: null,
        limitBytes: limit,
        scripts: [],
        message,
      });
      continue;
    }

    const measured = measurePageScriptWeight({
      html: htmlByRoute.get(route),
      scriptFiles,
      compression,
    });

    for (const url of measured.missing) {
      const message = `${route}: script file is missing: ${url}`;
      errors.push(message);
    }

    const kib = (measured.totalBytes / 1024).toFixed(1);
    let status;
    let message;
    if (limit === null) {
      status = "no limit recorded yet";
      message = `${route}: initial scripts ${measured.totalBytes} bytes (${kib} KiB, ${compression}). no limit recorded yet.`;
      if (requireLimits) errors.push(`${route}: no limit is recorded in scripts/data/page-weight.json.`);
    } else if (measured.totalBytes > limit) {
      status = "over limit";
      message = `${route}: initial JS ${kib} KiB (${measured.totalBytes} bytes) exceeds the recorded limit of ${limit} bytes (${(
        limit / 1024
      ).toFixed(1)} KiB). Inspect newly included client modules.`;
      errors.push(message);
    } else {
      status = "within limit";
      message = `${route}: initial scripts ${measured.totalBytes} bytes (${kib} KiB, ${compression}) is within the recorded limit of ${limit} bytes.`;
    }
    if (measured.missing.length > 0) {
      message += ` Missing script files: ${measured.missing.join(", ")}.`;
    }

    results.push({
      route,
      status,
      totalBytes: measured.totalBytes,
      limitBytes: limit,
      scripts: measured.scripts,
      missing: measured.missing,
      message,
    });
  }

  if (limitEntries.length === 0) errors.push("No page is listed, so nothing was checked.");
  return { results, errors, ok: errors.length === 0 };
}

import { createHash } from "node:crypto";
import { parse } from "parse5";
import { compileRoutes, headerValue } from "./csp-routing.mjs";

const existingDirectives = new Map([
  ["default-src", "'self'"],
  ["img-src", "'self' data: blob:"],
  ["font-src", "'self'"],
  ["connect-src", "'self'"],
  ["frame-ancestors", "'none'"],
  ["base-uri", "'self'"],
  ["form-action", "'self'"],
]);

const styleSources = new Map([
  ["strict", "'self'"],
  ["legacy", "'self' 'unsafe-inline'"],
]);

export function sha256(bytes, encoding = "base64") {
  return createHash("sha256").update(bytes).digest(encoding);
}

function attributes(node) {
  return Object.fromEntries((node.attrs ?? []).map(({ name, value }) => [name, value]));
}

export function inspectDocument(html) {
  const parsed = parse(html);
  const scripts = [];
  const robots = [];
  const externalScripts = [];
  const stylesheets = [];
  const styleAttributes = Object.create(null);
  let styleElements = 0;
  const headings = [];
  let applicationName;
  let hasMetaCsp = false;
  const queue = [parsed];
  while (queue.length > 0) {
    const node = queue.pop();
    if (node.childNodes) queue.push(...node.childNodes.toReversed());
    if (node.attrs?.some(({ name }) => name === "style")) {
      styleAttributes[node.tagName] = (styleAttributes[node.tagName] ?? 0) + 1;
    }
    if (node.tagName === "style") styleElements += 1;
    if (node.tagName === "link") {
      const attrs = attributes(node);
      if (attrs.href && attrs.rel?.toLowerCase().split(/\s+/).includes("stylesheet")) {
        stylesheets.push(attrs.href);
      }
    }
    if (node.tagName === "script") {
      const attrs = attributes(node);
      if (Object.hasOwn(attrs, "src")) {
        externalScripts.push(attrs.src);
      } else {
        const body = (node.childNodes ?? []).filter((child) => child.nodeName === "#text")
          .map((child) => child.value).join("");
        if (body) scripts.push(body);
      }
    }
    if (node.tagName === "h1") headings.push(node);
    if (node.tagName === "meta") {
      const attrs = attributes(node);
      if (attrs.name?.toLowerCase() === "robots") robots.push(attrs.content ?? "");
      if (attrs.name?.toLowerCase() === "application-name") applicationName = attrs.content;
      if (attrs["http-equiv"]?.trim().toLowerCase() === "content-security-policy") hasMetaCsp = true;
    }
  }

  const flight = [];
  for (const script of scripts) {
    const payload = /^self\.__next_f\.push\((\[[\s\S]*\])\);?$/.exec(script);
    if (!payload) continue;
    try {
      const [kind, chunk] = JSON.parse(payload[1]);
      if (kind === 1 && typeof chunk === "string") flight.push(chunk);
    } catch {
      // An unparseable chunk cannot establish a build identity.
    }
  }
  const roots = flight.join("").split("\n").filter((line) => line.startsWith("0:"));
  let buildId = null;
  if (roots.length === 1) {
    try {
      const root = JSON.parse(roots[0].slice(2));
      if (typeof root.b === "string") buildId = root.b;
    } catch {
      // Missing identity is handled by the caller's response contract.
    }
  }

  return {
    applicationName,
    buildId,
    externalScripts,
    hasMetaCsp,
    headingCount: headings.length,
    inlineHashes: scripts.map((body) => `sha256-${sha256(body)}`),
    robots,
    stylesheets,
    inlineStyles: { attributesByElement: styleAttributes, elements: styleElements },
  };
}

function canonicalHashSource(token) {
  const match = /^'(sha256-([A-Za-z0-9+/]{43}=))'$/.exec(token);
  if (!match) return null;
  const bytes = Buffer.from(match[2], "base64");
  return bytes.length === 32 && bytes.toString("base64") === match[2] ? match[1] : null;
}

function parseDirectives(policy) {
  if (typeof policy !== "string" || !policy || policy.includes(",")) {
    throw new Error("Expected one enforced CSP without comma-separated policies");
  }
  if (!/^[\x09\x20-\x7e]+$/.test(policy)) {
    throw new Error("CSP contains invalid whitespace or non-ASCII source text");
  }
  const directives = new Map();
  for (const raw of policy.split(";")) {
    const parts = raw.trim().split(/\s+/);
    const name = parts.shift().toLowerCase();
    if (!name) continue;
    if (directives.has(name)) throw new Error(`Duplicate CSP directive ${name}`);
    directives.set(name, parts);
  }
  return directives;
}

function directiveStyleMode(directives) {
  if (directives.has("style-src-attr") || directives.has("style-src-elem")) {
    throw new Error("Competing style-src-attr or style-src-elem directives");
  }
  const sources = directives.get("style-src")?.join(" ");
  for (const [mode, expected] of styleSources) {
    if (sources === expected) return mode;
  }
  throw new Error("Unsupported Ledgerful style-src policy");
}

// Use only after verifying the supplied package's attestation and identity.
export function packageStyleMode(config) {
  for (const route of config.routes ?? []) {
    if (headerValue(route, "content-security-policy-report-only") !== null) {
      throw new Error("Unexpected report-only Content Security Policy in Vercel package");
    }
  }
  const modes = new Set(compileRoutes(config).map(({ route, csp }) => {
    try {
      return directiveStyleMode(parseDirectives(csp));
    } catch (error) {
      throw new Error(`Vercel route ${route.src}: ${error.message}`, { cause: error });
    }
  }));
  if (modes.size !== 1) throw new Error("Vercel package must contain one consistent style policy");
  return modes.values().next().value;
}

export function verifyDocumentStyles(document, styleMode) {
  if (styleMode === "strict" &&
      (document.inlineStyles.elements || Object.keys(document.inlineStyles.attributesByElement).length)) {
    throw new Error("Strict style policy forbids emitted inline style attributes and elements");
  }
}

export function verifyDocumentCsp({ policies, reportOnly, document, additionalHashes, styleMode = "legacy" }) {
  if (policies.length !== 1 || !policies[0] || policies[0].includes(",") || document.hasMetaCsp) {
    throw new Error("Expected exactly one enforced CSP without a competing policy");
  }
  if (reportOnly.length) throw new Error("Unexpected report-only Content Security Policy");
  const directives = parseDirectives(policies[0]);
  if (!styleSources.has(styleMode) || directiveStyleMode(directives) !== styleMode) {
    throw new Error(`Non-script CSP directives differ from the Ledgerful policy (expected ${styleMode} style-src)`);
  }
  directives.delete("style-src");
  verifyDocumentStyles(document, styleMode);
  const sources = directives.get("script-src") ?? [];
  directives.delete("script-src");
  if (directives.size !== existingDirectives.size ||
      [...existingDirectives].some(([name, value]) => directives.get(name)?.join(" ") !== value)) {
    throw new Error("Non-script CSP directives differ from the Ledgerful policy");
  }
  const hashes = sources.filter((source) => source !== "'self'").map(canonicalHashSource);
  if (sources.filter((source) => source === "'self'").length !== 1 ||
      hashes.includes(null) || new Set(hashes).size !== hashes.length) {
    throw new Error("script-src must contain only 'self' and canonical SHA-256 hashes");
  }
  const allowed = new Set(hashes);
  const missing = [...new Set(document.inlineHashes)].filter((hash) => !allowed.has(hash));
  if (missing.length) throw new Error(`script-src is missing ${missing.length} actual inline script hash(es)`);
  if (additionalHashes !== undefined) {
    const expected = new Set([...document.inlineHashes, ...additionalHashes]);
    if (allowed.size !== expected.size || [...expected].some((hash) => !allowed.has(hash))) {
      throw new Error("script-src does not match the route and its documented fallback hashes");
    }
  }
}

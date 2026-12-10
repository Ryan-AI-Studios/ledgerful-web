import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "..", "scripts", "check-csp-output.mjs");

const hash = (text) => `sha256-${createHash("sha256").update(text).digest("base64")}`;
const scriptText = (name) => `console.log("${name}")`;

const TEXTS = {
  ok: scriptText("ok"),
  error: scriptText("global-error"),
  notFound: scriptText("not-found"),
  a: scriptText("route-a"),
  b: scriptText("route-b"),
  fresh: scriptText("new-route"),
  gone: scriptText("gone"),
  changed: scriptText("changed"),
};

const H = Object.fromEntries(Object.entries(TEXTS).map(([name, text]) => [name, hash(text)]));

const html = (text) => `<!doctype html><html><head><script>${text}</script></head><body>ok</body></html>`;

function page(route, name = "ok", prefix = "static") {
  const relative = route === "/" ? `${prefix}/index.html` : `${prefix}/${route.slice(1)}.html`;
  return { relative, html: html(TEXTS[name]) };
}

const cspRoute = (src, hashes, extra = {}) => ({
  src,
  headers: {
    "Content-Security-Policy": `default-src 'self'; script-src 'self' ${hashes.map((h) => `'${h}'`).join(" ")}; style-src 'self' 'unsafe-inline'`,
  },
  continue: true,
  ...extra,
});

// The headers next.config.ts emits: a global fallback first, then one rule per
// route, both with `continue: true`, so the later rule wins for its path.
function buildFixture({ manifest, pages, routes, skipManifest = false }) {
  const root = mkdtempSync(path.join(tmpdir(), "csp-output-"));
  mkdirSync(path.join(root, ".vercel", "output", "static"), { recursive: true });
  mkdirSync(path.join(root, ".csp"), { recursive: true });

  for (const entry of pages) {
    const target = path.join(root, ".vercel", "output", entry.relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, entry.html);
  }

  if (!skipManifest) {
    writeFileSync(path.join(root, ".csp", "csp-script-hashes.json"), JSON.stringify(manifest));
  }

  writeFileSync(path.join(root, ".vercel", "output", "config.json"), JSON.stringify({ version: 3, routes }));

  return root;
}

function run(root, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
  rmSync(root, { recursive: true, force: true });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

const fallback = cspRoute("^/(.*)$", [H.notFound, H.error]);
const home = cspRoute("^/(?:)?$", [H.ok, H.error]);
const manifestBase = { "/": [H.ok], "/_not-found": [H.notFound], "/_global-error": [H.error] };
const routesBase = [fallback, home];
const pagesBase = [page("/")];

test("a self-consistent build output passes", () => {
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 page\(s\) verified/);
});

const styleHeader = "Content-Security-Policy";
const strictRoutes = () => routesBase.map((route) => ({
  ...route,
  headers: { [styleHeader]: route.headers[styleHeader].replace(" 'unsafe-inline'", "") },
}));

test("strict style mode is explicit and archival mode verifies both package policies", () => {
  for (const [routes, requested, expected] of [
    [strictRoutes(), "strict", "strict"],
    [strictRoutes(), "package", "strict"],
    [routesBase, "package", "legacy"],
  ]) {
    const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes }), ["--style-mode", requested]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, new RegExp(`${expected} style policy`));
  }
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase }), ["--style-mode", "strict"]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /expected strict style-src policy, got legacy/);
});

test("archive style mode refuses mixed, weak, duplicate, and competing directives", () => {
  for (const [value, expected] of [
    ["style-src 'self' 'unsafe-inline'", /one consistent style policy/],
    ["style-src 'self' data:", /Unsupported Ledgerful style-src policy/],
    ["style-src 'self'; STYLE-SRC 'self'", /Duplicate CSP directive style-src/],
    ["style-src 'self'; style-src-elem 'self' 'unsafe-inline'", /Competing style-src/],
    ["style-src 'self'; style-src-attr 'unsafe-inline'", /Competing style-src/],
  ]) {
    const routes = strictRoutes();
    routes[1].headers[styleHeader] = routes[1].headers[styleHeader].replace("style-src 'self'", value);
    const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes }), ["--style-mode", "package"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, expected);
  }
});

test("strict style mode inspects emitted App, fallback and static documents", () => {
  for (const [relative, markup] of [
    ["functions/index.prerender-fallback.html", '<img style="color:transparent">'],
    ["functions/_global-error.prerender-fallback.html", "<style>body { color: red }</style>"],
    ["static/404.html", '<span style="color:red">error</span>'],
    ["static/500.html", "<style>body { color: red }</style>"],
    ["static/ledger/verifier.html", '<span style="color:red">proof</span>'],
  ]) {
    const pages = relative === "functions/index.prerender-fallback.html" ? [] : [...pagesBase];
    pages.push({ relative, html: html(TEXTS[relative.includes("index.") ? "ok" : "error"]).replace("ok</body>", `${markup}</body>`) });
    const result = run(buildFixture({ manifest: manifestBase, pages, routes: strictRoutes() }), ["--style-mode", "strict"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Strict style policy forbids emitted inline style/);
  }
});

test("a header bound to the wrong route fails, even though the hash exists elsewhere", () => {
  const result = run(
    buildFixture({
      manifest: { ...manifestBase, "/a": [H.a], "/b": [H.b] },
      pages: [page("/a", "a"), page("/b", "b")],
      routes: [fallback, cspRoute("^/a$", [H.b, H.error]), cspRoute("^/b$", [H.a, H.error])],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /\/a: inline script .* is not permitted by the CSP served for this path/);
});

test("a fallback that lands after the per-route rule overrides it and fails", () => {
  const result = run(
    buildFixture({
      manifest: { ...manifestBase, "/a": [H.a] },
      pages: [page("/a", "a")],
      routes: [cspRoute("^/a$", [H.a, H.error]), fallback],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /\/a: inline script .* is not permitted by the CSP served for this path/);
});

test("an unmanifested page cannot borrow another route's hash", () => {
  const result = run(
    buildFixture({
      manifest: { ...manifestBase, "/a": [H.a] },
      pages: [page("/a", "a"), page("/new", "fresh")],
      routes: [fallback, cspRoute("^/a$", [H.a, H.error])],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /\/new: inline script .* is not permitted by the CSP served for this path/);
});

test("a stale header hash from another build fails", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: pagesBase,
      routes: [fallback, cspRoute("^/(?:)?$", [H.ok, H.error, H.gone])],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /stale hash from another build/);
});

test("a stale hash on a rule for a deleted page fails too", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: pagesBase,
      routes: [...routesBase, cspRoute("^/gone$", [H.gone, H.error])],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /rule \^\/gone\$: carries .*\(stale hash from another build\)/);
});

test("a manifest route with no prerendered page fails instead of passing quietly", () => {
  const result = run(
    buildFixture({
      manifest: { ...manifestBase, "/gone": [H.gone] },
      pages: pagesBase,
      routes: [...routesBase, cspRoute("^/gone$", [H.gone, H.error])],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /manifest route\(s\) have no prerendered page/);
});

test("a page that drifted from its manifest entry fails", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: [page("/", "changed")],
      routes: [fallback, cspRoute("^/(?:)?$", [H.changed, H.ok, H.error])],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /do not match the hashed manifest/);
});

test("a missing global fallback fails", () => {
  const result = run(
    buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [home] }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no CSP applies to an unknown path/);
});

test("a weakened script-src fails", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] = route.headers["Content-Security-Policy"].replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("script-src-elem is judged, not ignored in favour of script-src", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] += "; script-src-elem 'self' 'unsafe-inline'";
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("a zero-page build output fails instead of verifying nothing", () => {
  const result = run(
    buildFixture({
      manifest: { "/_not-found": [H.notFound], "/_global-error": [H.error] },
      pages: [],
      routes: [fallback],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /no prerendered pages found/);
});

test("a missing manifest is exit 2, never a pass", () => {
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase, skipManifest: true }));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot read the generated CSP manifest/);
});

test("--root without a directory is exit 2", () => {
  const root = buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase });
  const result = spawnSync(process.execPath, [script, "--root"], { cwd: root, encoding: "utf8" });
  rmSync(root, { recursive: true, force: true });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /--root requires a directory/);
});

test("nested static index pages and functions layout are both mapped", () => {
  const result = run(
    buildFixture({
      manifest: { ...manifestBase, "/docs": [H.a], "/changelog": [H.b] },
      pages: [
        page("/"),
        { relative: "static/docs/index.html", html: html(TEXTS.a) },
        { relative: "functions/changelog.func/changelog.html", html: html(TEXTS.b) },
        { relative: "functions/blog.prerender-fallback.html", html: html(TEXTS.notFound) },
      ],
      routes: [
        fallback,
        home,
        cspRoute("^/docs$", [H.a, H.error]),
        cspRoute("^/changelog$", [H.b, H.error]),
        cspRoute("^/blog$", [H.notFound, H.error]),
      ],
    }),
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /4 page\(s\) verified/);
});

test("traced assets inside a function folder are not mistaken for its page", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: [page("/"), { relative: "functions/index.func/public/ledger/verifier.html", html: html(TEXTS.notFound) }],
      routes: routesBase,
    }),
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /1 page\(s\) verified/);
});

test("two files mapping to one route fail as ambiguous", () => {
  const result = run(
    buildFixture({
      manifest: { ...manifestBase, "/x": [H.ok] },
      pages: [page("/"), page("/x", "ok"), { relative: "functions/x.func/x.html", html: html(TEXTS.ok) }],
      routes: [...routesBase, cspRoute("^/x$", [H.ok, H.error])],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /two emitted files map to one route/);
});

test("a conditional rule without a CSP does not terminate the search", () => {
  const result = run(
    buildFixture({
      manifest: { "/a": [H.a], "/_not-found": [H.notFound], "/_global-error": [H.error] },
      pages: [page("/a", "a")],
      routes: [
        fallback,
        { src: "^/a$", has: [{ type: "header", key: "rsc" }], dest: "/a.rsc" },
        cspRoute("^/a$", [H.a, H.error]),
      ],
    }),
  );
  assert.equal(result.status, 0, result.stderr);
});

test("a conditional rule that carries a CSP is refused rather than guessed", () => {
  const result = run(
    buildFixture({
      manifest: { ...manifestBase, "/a": [H.a] },
      pages: [page("/a", "a")],
      routes: [
        fallback,
        cspRoute("^/a$", [H.a, H.error], { has: [{ type: "header", key: "rsc" }] }),
      ],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /routing table cannot be evaluated: conditional CSP rule/);
});

test("a CSP rule after a routing phase marker is refused, not silently reordered", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: pagesBase,
      routes: [fallback, { handle: "filesystem" }, home],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /appears after a routing phase marker/);
});

test("a transform that rewrites the CSP is refused", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: pagesBase,
      routes: [
        ...routesBase,
        { transforms: [{ type: "response.headers", op: "delete", target: { key: { pre: "content-security" } } }] },
      ],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /a route carries transforms/);
});

test("a comma-separated policy is reported rather than half-read", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] += ", default-src 'none'";
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /comma-separated policies/);
});

test("a weakened default-src is caught even when script-src-elem is strong", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] = `default-src 'self' 'unsafe-inline'; script-src-elem 'self' '${H.ok}' '${H.error}'`;
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("an environment file inside a build-internal directory is still caught", () => {
  const root = buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase });
  mkdirSync(path.join(root, ".vercel", "output", "static", "_next"), { recursive: true });
  writeFileSync(path.join(root, ".vercel", "output", "static", "_next", ".env.production.local"), "SECRET=1\n");
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /build output contains an environment file: static\/_next\/\.env\.production\.local/);
});

test("a file served under an override path is judged by that path", () => {
  // 404.html carries the not-found hashes. The fallback allows them, so the
  // file passes when judged at /404.html - and must fail when judged at the
  // clean path /404, whose rule allows only the error hash.
  const base = {
    manifest: manifestBase,
    pages: [page("/"), { relative: "static/404.html", html: html(TEXTS.notFound) }],
    routes: [...routesBase, cspRoute("^/404$", [H.error])],
  };

  const passing = run(buildFixture(base));
  assert.equal(passing.status, 0, passing.stderr);

  const root = buildFixture(base);
  const configPath = path.join(root, ".vercel", "output", "config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  config.overrides = { "404.html": { path: "404" } };
  writeFileSync(configPath, JSON.stringify(config));
  const failing = run(root);
  assert.equal(failing.status, 1);
  assert.match(failing.stderr, /\/404: inline script .* is not permitted by the CSP served for this path/);
});

test("a CSP rule that terminates routing is refused rather than mis-ordered", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  delete route.continue;
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CSP rule that terminates routing cannot be modelled/);
});

test("an important CSP rule is refused rather than mis-ordered", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: pagesBase,
      routes: [fallback, cspRoute("^/(?:)?$", [H.ok, H.error], { important: true })],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /marked important cannot be ordered/);
});

test("a duplicated script-src is judged by the first directive, as browsers do", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] = route.headers["Content-Security-Policy"].replace(
    "script-src 'self'",
    "script-src 'self' 'unsafe-inline'; script-src 'self'",
  );
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("a weakened script-src-attr fails even when script-src carries good hashes", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] += "; script-src-attr 'unsafe-inline'";
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("an environment file inside the build output fails", () => {
  const root = buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase });
  writeFileSync(path.join(root, ".vercel", "output", ".env.preview.local"), "SECRET=1\n");
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /build output contains an environment file/);
});

test("an uppercase hash algorithm is accepted when the digest matches", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] = route.headers["Content-Security-Policy"].replaceAll("sha256-", "SHA256-");
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 0, result.stderr);
});

test("a third-party script host is treated as weakening", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] =
    `default-src 'self'; script-src 'self' '${H.ok}' '${H.error}' https://cdn.example.com; style-src 'self'`;
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("a symlink with an absolute target is reported", (t) => {
  const root = buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase });
  const link = path.join(root, ".vercel", "output", "static", "linked");
  try {
    symlinkSync(path.join(root, ".vercel", "output", "static"), link, "junction");
  } catch {
    rmSync(root, { recursive: true, force: true });
    t.skip("symlinks are unavailable on this host");
    return;
  }
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /symlink uses an absolute target|symlink escapes the build output|cannot be resolved/);
});

test("script-src-elem without script-src or default-src is weakened", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] = `script-src-elem 'self' '${H.ok}' '${H.error}'`;
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("edge middleware is refused", () => {
  const result = run(
    buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [...routesBase, { middlewarePath: "middleware.js" }] }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /edge middleware cannot be evaluated/);
});

test("edge middleware placed after a phase marker is still refused", () => {
  const result = run(
    buildFixture({
      manifest: manifestBase,
      pages: pagesBase,
      routes: [fallback, { handle: "filesystem" }, { middlewarePath: "middleware.js" }],
    }),
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /edge middleware cannot be evaluated/);
});

test("a static nonce is treated as weakening", () => {
  const route = cspRoute("^/(?:)?$", [H.ok, H.error]);
  route.headers["Content-Security-Policy"] = `default-src 'self'; script-src 'self' 'nonce-abc123' '${H.ok}' '${H.error}'`;
  const result = run(buildFixture({ manifest: manifestBase, pages: pagesBase, routes: [fallback, route] }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /weakens script-src/);
});

test("a dangling symlink is reported", (t) => {
  const root = buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase });
  const link = path.join(root, ".vercel", "output", "static", "dangling");
  try {
    symlinkSync("missing.html", link);
  } catch (error) {
    if (!["EPERM", "EACCES", "EINVAL", "UNKNOWN"].includes(error.code)) throw error;
    rmSync(root, { recursive: true, force: true });
    t.skip("symlinks are unavailable on this host (permissions)");
    return;
  }
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /symlink cannot be resolved \(dangling or unreadable\)/);
});

test("a relative symlink that climbs out of the output is reported", (t) => {
  const root = buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase });
  const link = path.join(root, ".vercel", "output", "static", "escape");
  try {
    symlinkSync("../../outside.html", link);
  } catch (error) {
    if (!["EPERM", "EACCES", "EINVAL", "UNKNOWN"].includes(error.code)) throw error;
    rmSync(root, { recursive: true, force: true });
    t.skip("symlinks are unavailable on this host (permissions)");
    return;
  }
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /symlink target leaves the build output/);
});

test("a valid internal relative symlink is accepted", (t) => {
  const root = buildFixture({ manifest: manifestBase, pages: pagesBase, routes: routesBase });
  const link = path.join(root, ".vercel", "output", "static", "alias.txt");
  try {
    symlinkSync("index.html", link);
  } catch (error) {
    if (!["EPERM", "EACCES", "EINVAL", "UNKNOWN"].includes(error.code)) throw error;
    rmSync(root, { recursive: true, force: true });
    t.skip("symlinks are unavailable on this host (permissions)");
    return;
  }
  const result = run(root);
  assert.equal(result.status, 0, result.stderr);
});

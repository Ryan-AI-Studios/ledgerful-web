import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  PINNED_SOURCE_INSTALL,
  TOOLCHAIN_INSTALL,
  sourceInstallCopyFailures,
} from "../scripts/lib/source-install-copy.mjs";

const require = createRequire(import.meta.url);
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadInstallCommand() {
  const source = readFileSync(
    path.join(root, "src", "components", "install-command.tsx"),
    "utf8",
  );
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  const Icon = () => null;
  const localRequire = (specifier) => {
    if (specifier === "lucide-react") return { Check: Icon, Copy: Icon };
    if (specifier === "@/lib/content/install") {
      return {
        SOURCE_INSTALL_COMMAND: PINNED_SOURCE_INSTALL,
        SOURCE_TOOLCHAIN_URL: TOOLCHAIN_URL,
      };
    }
    return require(specifier);
  };
  new Function("require", "module", "exports", transpiled)(localRequire, mod, mod.exports);
  return mod.exports;
}

const TOOLCHAIN_URL =
  "https://github.com/Ryan-AI-Studios/Ledgerful/blob/main/rust-toolchain.toml";
const RELEASES_LINK = "/docs/cli#cargo-source";

const requirements = {
  home: {},
  install: { requireCommands: true, requiredLink: TOOLCHAIN_URL },
  "docs/cli": { requireCommands: true, requiredLink: TOOLCHAIN_URL },
  "docs/policy-check": { requireCommands: true, requiredLink: RELEASES_LINK },
  "docs/releases": { requiredLink: RELEASES_LINK },
};

const routeFixtures = {
  home: `<main><h1>Ledgerful</h1><p>Review repositories locally.</p></main>`,
  install: `<main><pre><code>${TOOLCHAIN_INSTALL}\n${PINNED_SOURCE_INSTALL}</code></pre>
    <a href="${TOOLCHAIN_URL}">Ledgerful's toolchain file</a></main>`,
  "docs/cli": `<main><p>Replace VERSION.</p>
    <pre><code>${TOOLCHAIN_INSTALL}\n${PINNED_SOURCE_INSTALL}</code></pre>
    <a href="${TOOLCHAIN_URL}">Ledgerful's toolchain file</a></main>`,
  "docs/policy-check": `<main><pre><code>name: Policy
    steps:
      - run: |
          ${TOOLCHAIN_INSTALL}
          ${PINNED_SOURCE_INSTALL}
      - name: Policy check</code></pre>
    <a href="${RELEASES_LINK}">the source-build guide</a></main>`,
  "docs/releases": `<main><a href="${RELEASES_LINK}">Cargo source-build steps</a></main>`,
};

function assertRouteFails(route, html, requirementsForRoute, label) {
  const failures = sourceInstallCopyFailures(route, html, requirementsForRoute);
  assert.ok(failures.length > 0, `${label}: expected failures, got none`);
  for (const failure of failures) {
    assert.ok(
      failure.startsWith(`Assert 23 FAIL [${route}]:`),
      `${label}: unexpected prefix in ${failure}`,
    );
  }
}

test("accepts a fully correct page for each route shape", () => {
  for (const [route, html] of Object.entries(routeFixtures)) {
    assert.deepEqual(
      sourceInstallCopyFailures(route, html, requirements[route]),
      [],
      route,
    );
  }
});

test("rejects an unpinned command in command-bearing attributes", () => {
  const oldCommand =
    "cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful";
  for (const html of [
    `<button title="${oldCommand}">Install</button>`,
    `<button aria-label="${oldCommand}">Install</button>`,
    `<input value="${oldCommand}" />`,
    `<input placeholder="${oldCommand}" />`,
    `<img alt="${oldCommand}" />`,
    `<div data-command="${oldCommand}">Install</div>`,
    `<div data-install-copy="${oldCommand}">Install</div>`,
  ]) {
    assertRouteFails("home", html, requirements.home, html);
  }
});

test("rejects the pre-PR compact home button title attribute", () => {
  const html = `<a title="cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful">Source install</a>`;
  assert.deepEqual(sourceInstallCopyFailures("home", html, requirements.home), [
    "Assert 23 FAIL [home]: found source install guidance without the pinned Rust toolchain",
  ]);
});

test("rejects a bare --git invocation in code", () => {
  assertRouteFails(
    "docs/releases",
    `<code>cargo install --git</code>`,
    requirements["docs/releases"],
    "bare --git",
  );
});

test("rejects unpinned commands in paragraph and preformatted text outside code", () => {
  const oldCommand =
    "cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful";
  assertRouteFails("home", `<p>Run ${oldCommand} now.</p>`, requirements.home, "p");
  assertRouteFails("home", `<pre>${oldCommand}</pre>`, requirements.home, "pre");
  assertRouteFails("home", `<div>${oldCommand}</div>`, requirements.home, "div text");
});

test("rejects a command wrapped with a backslash-newline continuation", () => {
  const wrapped = `<pre><code>cargo install --git \\
    https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful</code></pre>`;
  assertRouteFails("home", wrapped, requirements.home, "backslash continuation");
});

test("normalizes a pinned command wrapped with a backslash-newline continuation", () => {
  const wrappedPinned = `<code>cargo +VERSION install --git \\
    https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful --locked</code>`;
  assert.deepEqual(sourceInstallCopyFailures("home", wrappedPinned, requirements.home), []);
});

test("rejects pinned and unpinned commands on the same line", () => {
  const unpinned =
    "cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful";
  for (const separator of [" ", " && ", " ; "]) {
    const html = `<pre><code>${PINNED_SOURCE_INSTALL}${separator}${unpinned}</code></pre>`;
    assertRouteFails("home", html, requirements.home, `same line separator ${separator}`);
  }
});

test("rejects a pinned command with extra arguments or an unpinned full URL", () => {
  const unpinned =
    "cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful";
  assertRouteFails("home", `<code>${unpinned}</code>`, requirements.home, "unpinned");
  assertRouteFails(
    "home",
    `<code>${PINNED_SOURCE_INSTALL} --verbose</code>`,
    requirements.home,
    "pinned plus extra argument",
  );
});

test("requires the /docs/cli#cargo-source link on docs/releases without requiring command blocks", () => {
  assertRouteFails(
    "docs/releases",
    `<main><a href="${TOOLCHAIN_URL}">toolchain</a></main>`,
    requirements["docs/releases"],
    "missing releases link",
  );
  assert.deepEqual(
    sourceInstallCopyFailures(
      "docs/releases",
      `<main><a href="${RELEASES_LINK}">Cargo source-build steps</a></main>`,
      requirements["docs/releases"],
    ),
    [],
  );
});

test("allows cargo binstall --git but still requires missing route links", () => {
  const binstall = `<pre><code>cargo binstall --git https://github.com/Ryan-AI-Studios/Ledgerful</code></pre>`;
  assert.deepEqual(sourceInstallCopyFailures("home", binstall, requirements.home), []);
  assert.deepEqual(
    sourceInstallCopyFailures(
      "docs/releases",
      `${binstall}<a href="${RELEASES_LINK}">Cargo source-build steps</a>`,
      requirements["docs/releases"],
    ),
    [],
  );
  assertRouteFails(
    "install",
    `${binstall}<a href="${TOOLCHAIN_URL}">toolchain</a>`,
    requirements.install,
    "binstall does not satisfy source commands",
  );
});

test("ignores serialized payloads inside script, style, noscript and template", () => {
  const payload = `<script>self.__next_f.push([1,"cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful"])</script>
    <style>.x::after { content: "cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful"; }</style>
    <noscript><code>cargo install --git</code></noscript>
    <template><p>cargo install --git https://github.com/Ryan-AI-Studios/Ledgerful</p></template>`;
  const html = routeFixtures.install.replace("</main>", `${payload}</main>`);
  assert.deepEqual(sourceInstallCopyFailures("install", html, requirements.install), []);
});

test("rejects the old Rust toolchain wording even inside a serialized payload", () => {
  const html = routeFixtures.install.replace(
    "</main>",
    `<script>self.__next_f.push([1,"Rust 1.85+"])</script></main>`,
  );
  assert.equal(sourceInstallCopyFailures("install", html, requirements.install).length, 1);
});

test("keeps rejecting the old Rust toolchain wording", () => {
  for (const wording of [
    "Requires Rust 1.85+ to build.",
    "The stable toolchain is sufficient for source installs.",
  ]) {
    assertRouteFails("home", `<p>${wording}</p>`, requirements.home, wording);
  }
});

test("rejects missing rendered commands or toolchain links on required routes", () => {
  const noCommands = `<main><a href="${TOOLCHAIN_URL}">toolchain</a></main>`;
  assertRouteFails("install", noCommands, requirements.install, "missing commands");
  const noToolchainLine = `<main><pre><code>${PINNED_SOURCE_INSTALL}</code></pre>
    <a href="${TOOLCHAIN_URL}">toolchain</a></main>`;
  assertRouteFails("docs/cli", noToolchainLine, requirements["docs/cli"], "missing rustup line");
  const noLink = `<main><pre><code>${TOOLCHAIN_INSTALL}\n${PINNED_SOURCE_INSTALL}</code></pre></main>`;
  assertRouteFails(
    "docs/policy-check",
    noLink,
    requirements["docs/policy-check"],
    "missing policy-check link",
  );
});

test("decodes HTML entities before matching commands", () => {
  const html = `<p title="cargo install --git&#x20;https://github.com/Ryan-AI-Studios/Ledgerful --bin ledgerful">Install</p>`;
  assertRouteFails("home", html, requirements.home, "entity-encoded attribute command");
});

test("homepage source install guidance explains VERSION replacement before copying", () => {
  const { InstallCommand } = loadInstallCommand();
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(InstallCommand, { showToolchainGuidance: true }),
  );
  const guidanceAt = html.indexOf('class="install-command-guidance"');
  assert.ok(guidanceAt >= 0, "guidance paragraph missing");
  const commandAt = html.indexOf(`<pre><code>${PINNED_SOURCE_INSTALL}</code></pre>`);
  const buttonAt = html.indexOf("<button");
  assert.ok(commandAt > guidanceAt, "guidance must precede the source command");
  assert.ok(buttonAt > guidanceAt, "guidance must precede the copy button");
  assert.ok(
    html.includes("VERSION</code> with the Rust toolchain channel in"),
    "guidance must name VERSION and the Rust toolchain channel",
  );
  const anchor = /<a\b[^>]*>[\s\S]*?<\/a>/.exec(html);
  assert.ok(anchor, "toolchain link missing");
  assert.match(anchor[0], /href="https:\/\/github\.com\/Ryan-AI-Studios\/Ledgerful\/blob\/main\/rust-toolchain\.toml"/);
  assert.match(anchor[0], /target="_blank"/);
  assert.match(anchor[0], /rel="noopener noreferrer"/);
  assert.match(anchor[0], />rust-toolchain\.toml<\/a>$/);
  assert.ok(
    html.includes(`<pre><code>${PINNED_SOURCE_INSTALL}</code></pre>`),
    "the source install command must stay unchanged",
  );
  assert.doesNotMatch(html, /\sstyle="/i);

  const withoutGuidance = ReactDOMServer.renderToStaticMarkup(
    React.createElement(InstallCommand),
  );
  assert.ok(!withoutGuidance.includes("install-command-guidance"));
  assert.ok(withoutGuidance.includes(`<pre><code>${PINNED_SOURCE_INSTALL}</code></pre>`));
});

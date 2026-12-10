import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assertGoldenPathContents, verifyGoldenPathParity } from "../scripts/lib/golden-path-parity.mjs";

const root = process.cwd();
const guide = await readFile(path.join(root, "vendor/ledgerful/golden-path.md"), "utf8");
const canonical = [
  "ledgerful demo --keep --output ./ledgerful-demo",
  "cd ./ledgerful-demo",
  "ledgerful verify --signatures --chain",
  "ledgerful verify --signatures --against-export ./ledgerful-DEMO-evidence.zip",
];
const bash = canonical.join("\n");
const powershell = [
  "ledgerful demo --keep --output .\\ledgerful-demo",
  "Set-Location .\\ledgerful-demo",
  canonical[2],
  "ledgerful verify --signatures --against-export .\\ledgerful-DEMO-evidence.zip",
].join("\n");
function page(ps = powershell, sh = bash) {
  return `<html><body><div aria-label="Golden path PowerShell commands"><pre><code>${ps}</code></pre></div><div aria-label="Golden path Bash commands"><pre><code>${sh}</code></pre></div></body></html>`;
}
const fixture = () => ({ guide, html: page(), canonical, bash, powershell });

test("raw pin and all three literal surfaces match", async () => {
  await verifyGoldenPathParity({ root, ...fixture() });
});

test("parser accepts CRLF without changing byte-pin semantics", () => {
  const f = fixture();
  assert.doesNotThrow(() => assertGoldenPathContents({ ...f, guide: guide.replaceAll("\n", "\r\n"), html: f.html.replaceAll("\n", "\r\n"), bash: bash.replaceAll("\n", "\r\n"), powershell: powershell.replaceAll("\n", "\r\n") }));
});

test("a modified vendored byte fails before parsing", async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), "golden-pin-"));
  try {
    const dir = path.join(temp, "vendor/ledgerful");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "golden-path.md"), guide.replaceAll("\n", "\r\n"));
    await assert.rejects(verifyGoldenPathParity({ root: temp, ...fixture() }), /raw source pin/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("missing, extra, reordered, or changed arguments fail", () => {
  for (const wrong of [
    canonical.slice(0, 3).join("\n"),
    `${bash}\necho unexpected`,
    [canonical[1], canonical[0], ...canonical.slice(2)].join("\n"),
    bash.replace("--keep", "--keep --force"),
    bash.replace("./ledgerful-demo", "./other"),
  ]) {
    assert.throws(() => assertGoldenPathContents({ ...fixture(), bash: wrong }), /Web Bash/);
  }
});

test("matching wrong vendor and rendered shell adaptations still fail", () => {
  const bad = powershell.replace("Set-Location .\\ledgerful-demo", "cd .\\ledgerful-demo");
  const badGuide = guide.replace(powershell, bad);
  assert.notEqual(badGuide, guide);
  assert.throws(() => assertGoldenPathContents({ ...fixture(), guide: badGuide, powershell: bad, html: page(bad, bash) }), /Guide PowerShell adaptation/);
});

test("rendered code rejects drift, extra commands, wrong ordering and hidden wrappers", () => {
  const badPages = [
    page(powershell, `${bash}\necho unexpected`),
    page(powershell.replace("--keep", "--force"), bash),
    page().replace("<pre><code>", "<pre>unexpected<code>"),
    page().replace('aria-label="Golden path Bash commands"', 'style="display:none" aria-label="Golden path Bash commands"'),
    page().replace('aria-label="Golden path PowerShell commands"', 'aria-hidden="true" aria-label="Golden path PowerShell commands"'),
    page().replace("Set-Location", "<span hidden>Set-Location</span>"),
    page().replace("Golden path PowerShell commands", "Golden path Bash commands"),
    `<div aria-label="Golden path Bash commands"><pre><code>${bash}</code></pre></div><div aria-label="Golden path PowerShell commands"><pre><code>${powershell}</code></pre></div>`,
  ];
  for (const html of badPages) assert.throws(() => assertGoldenPathContents({ ...fixture(), html }), /Rendered/);
});

test("rejects duplicate sections, bare carriage returns and missing command blocks", () => {
  assert.throws(() => assertGoldenPathContents({ ...fixture(), guide: `${guide}\n### Bash (copy-paste)\n` }), /exactly one/);
  assert.throws(() => assertGoldenPathContents({ ...fixture(), guide: `${guide}\r` }), /bare carriage/);
  assert.throws(() => assertGoldenPathContents({ ...fixture(), html: "<main></main>" }), /Rendered/);
});

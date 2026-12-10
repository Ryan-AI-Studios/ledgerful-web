import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const bundle = resolve("public/ledger");
const manifestPath = resolve(bundle, "manifest.json");
const entriesPath = resolve(bundle, "entries.ndjson");
const verifierUrl = pathToFileURL(resolve(bundle, "verifier.html")).href;

const manifestInput = (page: Page) => page.getByLabel("Manifest (manifest.json)");
const entriesInput = (page: Page) => page.getByLabel("Entries (entries.ndjson)");
const submit = (page: Page) => page.getByRole("button", { name: "Verify files" });
const status = (page: Page) => page.getByRole("status");
const rows = (page: Page) => page.locator("#results tbody tr");

async function selectSample(page: Page) {
  await manifestInput(page).setInputFiles(manifestPath);
  await entriesInput(page).setInputFiles(entriesPath);
}

test("default Chromium verifies the tracked files without network activity", async ({ page, browserName }) => {
  expect(browserName).toBe("chromium");
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/^https?:/i.test(request.url())) requests.push(request.url());
  });
  await page.goto(verifierUrl);
  await expect(status(page)).toHaveText(/Choose both bundle files/);
  await expect(manifestInput(page)).toBeVisible();
  await expect(entriesInput(page)).toBeVisible();

  await selectSample(page);
  await entriesInput(page).focus();
  await page.keyboard.press("Tab");
  await expect(submit(page)).toBeFocused();
  await page.keyboard.press("Enter");

  const bytes = await readFile(entriesPath);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const sample = bytes.toString("utf8").trim().split("\n").map((line) => JSON.parse(line));
  const v2 = sample.filter((entry) => entry.sig_version >= 2).length;
  const v1 = sample.length - v2;
  expect(v1).toBeGreaterThan(0);
  expect(v2).toBeGreaterThan(0);
  await expect(status(page)).toHaveText(
    `Verification complete. ${v1} valid, 0 invalid, 0 unsigned, ${v2} not re-verified offline (v2) of ${sample.length} entries.`,
  );
  await expect(page.locator("#results .valid").first()).toHaveText("VALID");
  await expect(page.locator("#results p").nth(2)).toHaveText(`Entries: MATCH (${digest})`);
  await expect(page.locator("#results")).toContainText("Full prev_hash walk is not re-verified offline");
  await expect(rows(page)).toHaveCount(sample.length);
  expect(requests).toEqual([]);
});

test("local retries clear old results and reject altered bytes, malformed UTF-8 and missing files", async ({ page }) => {
  await page.goto(verifierUrl);
  await selectSample(page);
  await submit(page).click();
  await expect(status(page)).toContainText("Verification complete.");
  const sampleCount = await rows(page).count();
  expect(sampleCount).toBeGreaterThan(0);

  const original = await readFile(entriesPath);
  // A decoded/re-encoded hash would silently drop this BOM and match the sample.
  await entriesInput(page).setInputFiles({
    name: "renamed-entries.ndjson",
    mimeType: "application/x-ndjson",
    buffer: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), original]),
  });
  await submit(page).click();
  await expect(status(page)).toContainText("Verification failed: entries SHA-256 does not match");
  await expect(page.locator("#results")).toContainText("Entries: MISMATCH");
  await expect(rows(page)).toHaveCount(sampleCount);

  await entriesInput(page).setInputFiles({
    name: "invalid-encoding.ndjson",
    mimeType: "application/x-ndjson",
    buffer: Buffer.from([0xc3, 0x28]),
  });
  await submit(page).click();
  await expect(status(page)).toHaveText("Verification failed: entries.ndjson is not valid UTF-8");
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("#results")).toContainText("Entries: MISMATCH");

  await manifestInput(page).setInputFiles([]);
  await submit(page).click();
  await expect(status(page)).toHaveText("Verification failed: Choose both manifest.json and entries.ndjson");
  await expect(page.locator("#results")).toBeEmpty();

  await manifestInput(page).setInputFiles({
    name: "malformed-manifest.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await submit(page).click();
  await expect(status(page)).toHaveText("Verification failed: manifest.json is not valid JSON");
  await expect(page.locator("#results")).toBeEmpty();

  await selectSample(page);
  await submit(page).click();
  await expect(status(page)).toContainText("Verification complete.");
  await expect(status(page)).not.toHaveClass("invalid");
  await expect(rows(page)).toHaveCount(sampleCount);
});

test("local file selection renders hostile fields as text", async ({ page }) => {
  await page.goto(verifierUrl);
  const hostile = '<img src="https://example.invalid" onerror="window.__localXss=1"><script>window.__localXss=1</script>';
  const body = Buffer.from(JSON.stringify({ tx_id: "hostile", category: "DOCS", summary: hostile }) + "\n");
  const hash = createHash("sha256").update(body).digest("hex");
  await manifestInput(page).setInputFiles({
    name: "manifest-with-unsigned-test.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ entriesSha256: hash, entryCount: 1 })),
  });
  await entriesInput(page).setInputFiles({ name: "entries.ndjson", mimeType: "application/x-ndjson", buffer: body });
  await submit(page).click();
  await expect(status(page)).toContainText("1 unsigned");
  await expect(rows(page).locator("td").nth(2)).toHaveText(hostile);
  await expect(page.locator("#results img, #results script")).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.get(window, "__localXss"))).toBeUndefined();
});

test("unsigned generated samples use only one consistent entries descriptor", async ({ page }) => {
  await page.goto(verifierUrl);
  const tracked = (await readFile(entriesPath, "utf8")).trim().split("\n");
  const v1 = tracked.find((line) => (JSON.parse(line).sig_version ?? 1) === 1);
  expect(v1).toBeDefined();
  const body = Buffer.from(v1 + "\n");
  const hash = createHash("sha256").update(body).digest("hex");
  const descriptor = { name: "entries.ndjson", sha256: hash, size: body.length };
  const sample = { bundleType: "sample", entryCount: 1, files: [descriptor] };
  await entriesInput(page).setInputFiles({ name: "entries.ndjson", mimeType: "application/x-ndjson", buffer: body });
  const verifyManifest = async (manifest: object) => {
    await manifestInput(page).setInputFiles({
      name: "sample-manifest.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(manifest)),
    });
    await submit(page).click();
  };

  await verifyManifest(sample);
  await expect(status(page)).toContainText("1 valid, 0 invalid, 0 unsigned");
  await expect(page.locator("#results p").first()).toHaveText("Manifest: UNSIGNED");
  await expect(page.locator("#results p").nth(1)).toHaveText(`Entries: MATCH (${hash})`);

  await verifyManifest({ ...sample, entriesSha256: hash });
  await expect(status(page)).toContainText("1 valid, 0 invalid, 0 unsigned");
  await verifyManifest({ ...sample, entriesSha256: "0".repeat(64) });
  await expect(status(page)).toContainText("conflicting entries SHA-256 hashes");
  await verifyManifest({ ...sample, files: [descriptor, descriptor] });
  await expect(status(page)).toContainText("exactly one entries.ndjson file");
  await verifyManifest({ ...sample, files: [{ ...descriptor, sha256: "invalid" }] });
  await expect(status(page)).toContainText("exactly one entries.ndjson file");
  await verifyManifest({ ...sample, files: [{ ...descriptor, size: body.length + 1 }] });
  await expect(status(page)).toContainText("byte size does not match");
  const signed = JSON.parse(await readFile(manifestPath, "utf8"));
  await verifyManifest({ ...sample, signature: signed.signature, publicKey: signed.publicKey });
  await expect(status(page)).toContainText("manifest.json is missing the entries SHA-256 hash");
  await verifyManifest({ files: [descriptor] });
  await expect(status(page)).toContainText("manifest.json is missing the entries SHA-256 hash");
});

test("local verification separates invalid signatures and unavailable crypto", async ({ page }) => {
  await page.goto(verifierUrl);
  await selectSample(page);
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  manifest.signature = (manifest.signature[0] === "0" ? "1" : "0") + manifest.signature.slice(1);
  await manifestInput(page).setInputFiles({
    name: "modified-manifest.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(manifest)),
  });
  await submit(page).click();
  await expect(status(page)).toContainText("Verification failed: manifest signature is invalid");
  await expect(page.locator("#results p").first()).toHaveText("Manifest: INVALID");

  await page.addInitScript(() => {
    Object.defineProperty(SubtleCrypto.prototype, "importKey", {
      value: async () => { throw new DOMException("fixture", "NotSupportedError"); },
    });
  });
  await page.reload();
  expect(await page.evaluate(() => Boolean(window.crypto.subtle))).toBe(true);
  await selectSample(page);
  await submit(page).click();
  await expect(status(page)).toHaveText("Ed25519 is unavailable in this browser. Use the CLI verifier instead.");
  await expect(page.locator("#results")).toBeEmpty();

  await page.addInitScript(() => {
    Object.defineProperty(window.crypto, "subtle", { value: undefined });
  });
  await page.reload();
  await selectSample(page);
  await submit(page).click();
  await expect(status(page)).toHaveText("WebCrypto is unavailable in this browser. Use the CLI verifier instead.");
});

test("hosted verifier loads its published files automatically", async ({ page }) => {
  await page.goto("/ledger/verifier.html");
  await expect(page.getByRole("group", { name: "Verify local bundle files" })).toBeHidden();
  await expect(status(page)).toContainText("Verification complete.");
  await expect(page.locator("#results p").first()).toHaveText("Manifest: VALID");
  await expect(page.locator("#results")).toContainText(/Entries: MATCH \([a-f\d]{64}\)/);
});

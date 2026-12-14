#!/usr/bin/env node
/**
 * Render five static social cards in standalone Chromium.
 * Run npm run generate:og from an installed checkout. Each 1200x630 card
 * uses route metadata and the crop of the hosted synthetic invoice capture.
 * public/evidence/invoice-og.json records the source and output digests.
 */

import { chromium } from "@playwright/test";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const OUTPUT_DIR = path.join(REPO_ROOT, "public", "og");
const DASHBOARD_IMAGE_REL = "product/dashboard-risk-summary-detail.avif";
const DASHBOARD_IMAGE_PATH = path.join(REPO_ROOT, "public", DASHBOARD_IMAGE_REL);
const RECEIPT_REL = "evidence/invoice-capture.json";
const PROVENANCE_PATH = path.join(REPO_ROOT, "public", "evidence/invoice-og.json");
const SIZE = { width: 1200, height: 630 };

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

// Real dark-theme tokens, copied verbatim from `src/app/globals.css`
// `:root` (dark is the server-rendered, no-JavaScript default per
// DESIGN.md "Theme behavior"). Kept as a flat object here rather than
// re-reading globals.css at runtime so the generated HTML has no build
// dependency on Tailwind/PostCSS processing the OKLCH-to-RGB fallback
// step — Playwright's bundled Chromium renders `oklch()` natively.
const TOKENS = {
  canvas: "oklch(0.15 0.012 220)",
  surfaceRaised: "oklch(0.19 0.016 220)",
  inkPrimary: "oklch(0.95 0.006 210)",
  inkMuted: "oklch(0.76 0.018 210)",
  brand: "oklch(0.72 0.105 205)",
  brandStrong: "oklch(0.82 0.09 205)",
  onBrand: "oklch(0.15 0.025 220)",
  rule: "oklch(0.35 0.018 220)",
  terminalBg: "oklch(0.12 0.012 220)",
  terminalText: "oklch(0.91 0.012 180)",
  terminalBorder: "oklch(0.31 0.015 220)",
};

// Lucide `shield-check` icon paths, copied verbatim from
// node_modules/lucide-react/dist/esm/icons/shield-check.mjs — the same
// icon `SiteHeader` uses for the real brand glyph (src/components/site-header.tsx).
const SHIELD_CHECK_PATHS = [
  "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
  "m9 12 2 2 4-4",
];

const ROUTES = [
  {
    slug: "home",
    routePath: "/",
    metadataPath: "src/app/page.tsx",
    title: "Understand code change risk before it ships. Runs locally.",
    descriptionKey: "home",
  },
  {
    slug: "trust",
    routePath: "/trust",
    metadataPath: "src/app/trust/page.tsx",
    title: "Trust and security — local-first data flow and SOC 2-style evidence",
    descriptionKey: "trust",
  },
  {
    slug: "pricing",
    routePath: "/editions",
    metadataPath: "src/app/editions/page.tsx",
    title: "Editions — licenses and feature states",
    descriptionKey: "pricing",
  },
  {
    slug: "install",
    routePath: "/install",
    metadataPath: "src/app/install/page.tsx",
    title: "Install the Ledgerful CLI",
    descriptionKey: "install",
  },
  {
    slug: "architecture",
    routePath: "/architecture",
    metadataPath: "src/app/architecture/page.tsx",
    title: "How Ledgerful works locally",
    descriptionKey: "architecture",
  },
];

function routeDescription(navigation, key) {
  const descriptions = navigation.split("export const pageDescriptions = {")[1];
  const description = descriptions?.match(new RegExp(String.raw`^  ${key}:\s*"([^"]+)"`, "m"))?.[1];
  if (!description) throw new Error(`Missing navigation description for ${key}`);
  return description;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function titleFontSize(title) {
  if (title.length > 50) return 40;
  if (title.length > 35) return 46;
  return 56;
}

function buildHtml({ title, routePath, description, command, commandLabel, dashboardDataUri, evidenceCaption, releaseTag }) {
  const fontSize = titleFontSize(title);
  const shieldPaths = SHIELD_CHECK_PATHS.map((d) => `<path d="${d}" />`).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: ${SIZE.width}px;
    height: ${SIZE.height}px;
    overflow: hidden;
    background: ${TOKENS.canvas};
    color: ${TOKENS.inkPrimary};
    font-family: -apple-system, "Segoe UI", "Helvetica Neue", Arial, sans-serif;
  }
  .card {
    display: flex;
    width: ${SIZE.width}px;
    height: ${SIZE.height}px;
  }
  .copy {
    display: flex;
    flex-direction: column;
    width: 620px;
    padding: 56px;
    min-width: 0;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 760;
    font-size: 21px;
    color: ${TOKENS.inkPrimary};
  }
  .brand-glyph {
    display: grid;
    place-items: center;
    width: 34px;
    height: 34px;
    border-radius: 9px;
    background: ${TOKENS.brand};
    color: ${TOKENS.onBrand};
    flex-shrink: 0;
  }
  .kicker {
    width: fit-content;
    margin-top: 26px;
    border: 1px solid ${TOKENS.rule};
    border-radius: 999px;
    padding: 6px 12px;
    color: ${TOKENS.brandStrong};
    font-family: "Consolas", "SFMono-Regular", Menlo, monospace;
    font-size: 14px;
    font-weight: 600;
  }
  h1 {
    margin: 20px 0 0;
    max-width: 560px;
    font-size: ${fontSize}px;
    line-height: 1.06;
    letter-spacing: -0.03em;
    font-weight: 780;
    color: ${TOKENS.inkPrimary};
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
  }
  p.description {
    margin: 16px 0 0;
    max-width: 560px;
    color: ${TOKENS.inkMuted};
    font-size: 20px;
    line-height: 1.5;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    overflow-wrap: break-word;
  }
  .spacer { flex: 1; }
  .cli-chip {
    width: fit-content;
    max-width: 560px;
    border: 1px solid ${TOKENS.terminalBorder};
    border-radius: 8px;
    background: ${TOKENS.terminalBg};
    padding: 12px 16px;
  }
  .cli-chip .cli-line {
    color: ${TOKENS.terminalText};
    font-family: "Consolas", "SFMono-Regular", Menlo, monospace;
    font-size: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .cli-chip .cli-line .prompt { color: ${TOKENS.brandStrong}; margin-right: 8px; }
  .cli-chip .cli-label {
    margin-top: 6px;
    color: ${TOKENS.inkMuted};
    font-family: "Consolas", "SFMono-Regular", Menlo, monospace;
    font-size: 12px;
  }
  .evidence {
    display: flex;
    flex-direction: column;
    width: 580px;
    height: ${SIZE.height}px;
    border-left: 1px solid ${TOKENS.rule};
    background: ${TOKENS.surfaceRaised};
  }
  .evidence-media {
    flex: 1;
    min-height: 0;
    background-image: url("${dashboardDataUri}");
    background-size: calc(100% - 40px) auto;
    background-position: center;
    background-repeat: no-repeat;
  }
  .evidence-meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 12px 20px;
    border-top: 1px solid ${TOKENS.rule};
    font-family: "Consolas", "SFMono-Regular", Menlo, monospace;
    font-size: 13px;
  }
  .evidence-meta .evidence-caption { color: ${TOKENS.inkMuted}; }
  .evidence-meta .evidence-url { color: ${TOKENS.inkPrimary}; font-weight: 620; }
</style>
</head>
<body>
  <div class="card">
    <div class="copy">
      <div class="brand-row">
        <span class="brand-glyph">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${shieldPaths}</svg>
        </span>
        <span>Ledgerful</span>
      </div>
      <div class="kicker">ledgerful.dev${routePath === "/" ? "" : escapeHtml(routePath)}</div>
      <h1>${escapeHtml(title)}</h1>
      <p class="description">${escapeHtml(description)}</p>
      <div class="spacer"></div>
      <div class="cli-chip">
        <div class="cli-line"><span class="prompt">$</span>${escapeHtml(command)}</div>
        <div class="cli-label">${escapeHtml(commandLabel)}</div>
      </div>
    </div>
    <div class="evidence">
      <div class="evidence-media"></div>
      <div class="evidence-meta">
        <span class="evidence-caption">${escapeHtml(evidenceCaption)}</span>
        <span class="evidence-url">Ledgerful ${escapeHtml(releaseTag)}</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function main() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const [receiptBytes, dashboardBuffer, navigation] = await Promise.all([
    readFile(path.join(REPO_ROOT, "public", RECEIPT_REL)),
    readFile(DASHBOARD_IMAGE_PATH),
    readFile(path.join(REPO_ROOT, "src/lib/content/navigation.ts"), "utf8"),
  ]);
  const receipt = JSON.parse(receiptBytes);
  const dashboardDataUri = `data:image/avif;base64,${dashboardBuffer.toString("base64")}`;
  const command = [receipt.commands["child-package"].command, ...receipt.commands["child-package"].args].join(" ");
  const commandLabel = `Invoice fixture · ${receipt.parentTest.observedTotalCents}¢ failed · ${receipt.childTest.observedTotalCents}¢ passed`;
  const evidenceCaption = "Synthetic invoice · Change Evidence";
  const provenance = {
    schemaVersion: 1,
    size: SIZE,
    receipt: { path: RECEIPT_REL, sha256: sha256(receiptBytes) },
    dashboard: {
      path: DASHBOARD_IMAGE_REL,
      sha256: sha256(dashboardBuffer),
      sourceSha256: receipt.screenshot.sha256,
    },
    command,
    commandLabel,
    commandSource: "commands.child-package, parentTest and childTest in the capture receipt",
    evidenceCaption,
    releaseTag: receipt.release.tag,
    cards: [],
  };

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: SIZE, deviceScaleFactor: 1, colorScheme: "dark" });
    for (const route of ROUTES) {
      const metadata = await readFile(path.join(REPO_ROOT, route.metadataPath), "utf8");
      if (!metadata.includes(route.title)) throw new Error(`Title drift in ${route.metadataPath}`);
      const description = routeDescription(navigation, route.descriptionKey);
      await page.setContent(buildHtml({
        ...route, description, command, commandLabel, dashboardDataUri, evidenceCaption,
        releaseTag: receipt.release.tag,
      }), { waitUntil: "load" });

      const filename = `${route.slug}.png`;
      const screenshot = await page.screenshot({ path: path.join(OUTPUT_DIR, filename), type: "png" });
      provenance.cards.push({
        filename,
        sha256: sha256(screenshot),
        route: route.routePath,
        title: route.title,
        titleSource: route.metadataPath,
        description,
        descriptionSource: `src/lib/content/navigation.ts pageDescriptions.${route.descriptionKey}`,
      });
      console.log(`[generate-og-images] rendered ${filename}`);
    }
    await writeFile(PROVENANCE_PATH, JSON.stringify(provenance, null, 2) + "\n", "utf8");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[generate-og-images] FAILED:", err);
  process.exit(1);
});

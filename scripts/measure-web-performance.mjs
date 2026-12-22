/**
 * measure-web-performance.mjs
 *
 * Manual hosted comparison for track 0677. Runs only in GitHub Actions.
 *
 * Usage:
 *   node scripts/measure-web-performance.mjs <baseline-url> <candidate-url> \
 *     <baseline-sha> <candidate-sha> <output-folder>
 *
 * The script measures cold visits in fresh browser contexts, one visit at a
 * time, alternating baseline and candidate. It records the first load before
 * scrolling, then scrolls slowly and records the requests loaded during the
 * scroll. Raw samples are written as JSON, the Markdown report is rendered by
 * scripts/lib/web-performance.mjs, and one screenshot is saved for each page
 * and profile of the candidate.
 */
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LAYOUT_SHIFT_WINDOW,
  checkComparability,
  compareResultSets,
  cumulativeLayoutShift,
  groupLayoutShifts,
  renderReport,
  longTaskWindowEndMs,
  longTasksWithin,
  visitProblem,
} from "./lib/web-performance.mjs";

export const PAGES = ["/", "/docs", "/install", "/architecture", "/docs/change-review"];
export const CANDIDATE_ONLY_PAGES = ["/docs/change-review"];
export const VISITS_PER_PAGE = 5;
export const LONG_TASK_AFTER_LOAD_MS = 3000;
export const SCROLL_STEP_DELAY_MS = 250;
export const SCROLL_SETTLE_MS = 1000;

export const PROFILES = [
  {
    id: "mobile",
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
    theme: "light",
    network: {
      downloadBytesPerSecond: 200_000,
      uploadBytesPerSecond: 93_750,
      latencyMs: 150,
    },
    cpuSlowdown: 4,
  },
  {
    id: "desktop",
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    hasTouch: false,
    isMobile: false,
    theme: "light",
    network: {
      downloadBytesPerSecond: 1_250_000,
      uploadBytesPerSecond: 625_000,
      latencyMs: 40,
    },
    cpuSlowdown: 1,
  },
];

const LONG_TASK_WINDOW_DESCRIPTION = `From navigation start until ${LONG_TASK_AFTER_LOAD_MS} ms after the load event`;

function pageSlug(pagePath) {
  if (pagePath === "/") return "home";
  return pagePath
    .replace(/^\/+|\/+$/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .toLowerCase();
}

function normalizeResourceType(rawType) {
  const type = String(rawType ?? "").toLowerCase();
  if (
    [
      "document",
      "script",
      "stylesheet",
      "image",
      "font",
      "media",
      "fetch",
      "xhr",
      "eventsource",
      "websocket",
      "manifest",
      "texttrack",
    ].includes(type)
  ) {
    return type;
  }
  return "other";
}

function attachNetworkCapture(client) {
  const order = [];
  const byId = new Map();
  let firstWallTime = null;

  client.on("Network.requestWillBeSent", (event) => {
    const url = event.request?.url;
    if (!url || url.startsWith("data:") || url.startsWith("blob:")) return;
    if (firstWallTime === null) firstWallTime = event.wallTime;
    // A redirect reuses the request id, so close the first request here.
    const redirected = event.redirectResponse ? byId.get(event.requestId) : undefined;
    if (redirected) {
      redirected.status = event.redirectResponse.status ?? null;
      redirected.encodedBytes = event.redirectResponse.encodedDataLength || 0;
    }
    const entry = {
      requestId: event.requestId,
      url,
      method: event.request?.method ?? "GET",
      rawType: event.type ?? "Other",
      resourceType: normalizeResourceType(event.type),
      status: null,
      encodedBytes: 0,
      decodedBytes: null,
      startMs:
        firstWallTime === null || !Number.isFinite(event.wallTime)
          ? 0
          : Math.round((event.wallTime - firstWallTime) * 1000),
      failed: false,
      error: null,
      phase: null,
    };
    byId.set(event.requestId, entry);
    order.push(entry);
  });

  client.on("Network.responseReceived", (event) => {
    const entry = byId.get(event.requestId);
    if (!entry) return;
    entry.status = event.response?.status ?? null;
    if (event.type) {
      entry.rawType = event.type;
      entry.resourceType = normalizeResourceType(event.type);
    }
  });

  client.on("Network.loadingFinished", (event) => {
    const entry = byId.get(event.requestId);
    if (!entry) return;
    entry.encodedBytes = Number.isFinite(event.encodedDataLength) ? event.encodedDataLength : 0;
  });

  client.on("Network.loadingFailed", (event) => {
    const entry = byId.get(event.requestId);
    if (entry) {
      entry.failed = true;
      entry.error = event.errorText ?? "request error";
    }
  });

  return { order };
}

function installPerformanceCollectors() {
  const state = {
    lcpEntries: [],
    layoutShifts: [],
    longTasks: [],
    unobserved: [],
  };

  function serializeElement(element) {
    if (!element || !element.tagName) return null;
    const text = (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
    return {
      tagName: element.tagName.toLowerCase(),
      id: element.id || "",
      className: typeof element.className === "string" ? element.className : "",
      text,
      src: element.currentSrc || element.getAttribute?.("src") || "",
      alt: element.getAttribute?.("alt") || "",
    };
  }

  function observe(type, callback) {
    // An unsupported type does not throw, it is ignored.
    if (!PerformanceObserver.supportedEntryTypes?.includes(type)) {
      state.unobserved.push(type);
      return null;
    }
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) callback(entry);
      });
      observer.observe({ type, buffered: true });
      return observer;
    } catch {
      state.unobserved.push(type);
      return null;
    }
  }

  observe("largest-contentful-paint", (entry) => {
    state.lcpEntries.push({
      startTime: entry.startTime,
      renderTime: entry.renderTime || entry.loadTime || entry.startTime,
      size: entry.size,
      url: entry.url || "",
      element: serializeElement(entry.element),
    });
  });

  observe("layout-shift", (entry) => {
    if (entry.hadRecentInput) return;
    state.layoutShifts.push({ startTime: entry.startTime, value: entry.value });
  });

  observe("longtask", (entry) => {
    state.longTasks.push({ startTime: entry.startTime, duration: entry.duration });
  });

  window.__webPerfSnapshot = () => {
    const navigation = performance.getEntriesByType("navigation")[0] ?? null;
    const resources = performance.getEntriesByType("resource").map((entry) => ({
      name: entry.name,
      initiatorType: entry.initiatorType,
      startTime: entry.startTime,
      duration: entry.duration,
      transferSize: entry.transferSize,
      encodedBodySize: entry.encodedBodySize,
      decodedBodySize: entry.decodedBodySize,
      responseStatus: entry.responseStatus ?? null,
    }));
    const lcp = state.lcpEntries.length > 0 ? state.lcpEntries[state.lcpEntries.length - 1] : null;
    return {
      now: performance.now(),
      loadEventEnd: navigation ? navigation.loadEventEnd : null,
      domContentLoadedEventEnd: navigation ? navigation.domContentLoadedEventEnd : null,
      lcp,
      lcpCandidates: state.lcpEntries.slice(),
      layoutShifts: state.layoutShifts.slice(),
      longTasks: state.longTasks.slice(),
      unobserved: state.unobserved.slice(),
      resources,
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    };
  };
}

function copyRequests(requests, resourceEntries, phase) {
  const decodedByUrl = new Map();
  for (const entry of resourceEntries) {
    decodedByUrl.set(entry.name, entry);
  }
  return requests.map((entry) => {
    const resource = decodedByUrl.get(entry.url);
    return {
      url: entry.url,
      method: entry.method,
      resourceType: entry.resourceType,
      rawType: entry.rawType,
      status: entry.status,
      encodedBytes: entry.encodedBytes,
      decodedBytes: resource && Number.isFinite(resource.decodedBodySize) ? resource.decodedBodySize : null,
      startMs: entry.startMs,
      phase,
      error: entry.error,
    };
  });
}

function sumEncoded(requests, resourceType) {
  return requests
    .filter((request) => request.resourceType === resourceType)
    .reduce(
      (total, request) =>
        total + (Number.isFinite(request.encodedBytes) ? request.encodedBytes : 0),
      0,
    );
}

async function scrollPage(page, profile) {
  const step = Math.max(300, Math.round(profile.viewport.height * 0.5));
  let steps = 0;
  for (let index = 0; index < 120; index += 1) {
    const metrics = await page.evaluate(() => ({
      y: window.scrollY,
      height: document.documentElement.scrollHeight,
      viewport: window.innerHeight,
    }));
    if (metrics.y + metrics.viewport >= metrics.height - 2) break;
    await page.evaluate((distance) => window.scrollBy(0, distance), step);
    await page.waitForTimeout(SCROLL_STEP_DELAY_MS);
    steps += 1;
  }
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  steps += 1;
  return steps;
}

async function measureVisit({
  browser,
  site,
  pagePath,
  profile,
  visit,
  baseUrl,
  outputDir,
  takeScreenshot,
}) {
  const startedAt = Date.now();
  const sample = {
    site,
    page: pagePath,
    profile: profile.id,
    visit,
    ok: false,
    error: null,
    durationMs: null,
    lcpMs: null,
    lcpElement: null,
    lcpCandidates: [],
    cls: null,
    layoutShifts: [],
    layoutShiftWindows: [],
    longTaskTimeMs: null,
    longTaskCount: null,
    longTaskMaxMs: null,
    longTaskWindow: null,
    longTasks: [],
    scriptBytes: null,
    scriptDecodedBytes: null,
    imageBytes: null,
    fontRequests: [],
    fontRequestCount: null,
    requests: [],
    failedRequests: [],
    scroll: null,
    screenshot: null,
    consoleErrors: [],
    pageErrors: [],
  };

  let context;
  try {
    context = await browser.newContext({
      viewport: profile.viewport,
      deviceScaleFactor: profile.deviceScaleFactor,
      hasTouch: profile.hasTouch,
      isMobile: profile.isMobile,
      serviceWorkers: "block",
      colorScheme: profile.theme,
      reducedMotion: "no-preference",
      locale: "en-US",
      timezoneId: "UTC",
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => sample.pageErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") sample.consoleErrors.push(message.text());
    });

    const client = await context.newCDPSession(page);
    await client.send("Network.enable");
    await client.send("Network.setCacheDisabled", { cacheDisabled: true });
    await client.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: profile.network.latencyMs,
      downloadThroughput: profile.network.downloadBytesPerSecond,
      uploadThroughput: profile.network.uploadBytesPerSecond,
    });
    await client.send("Emulation.setCPUThrottlingRate", { rate: profile.cpuSlowdown });
    await client.send("Emulation.setEmulatedMedia", {
      media: "screen",
      features: [
        { name: "prefers-color-scheme", value: profile.theme },
        { name: "prefers-reduced-motion", value: "no-preference" },
      ],
    });

    const capture = attachNetworkCapture(client);
    await page.addInitScript(installPerformanceCollectors);

    const url = `${baseUrl}${pagePath}`;
    const response = await page.goto(url, { waitUntil: "load", timeout: 60_000 });
    if (!response || response.status() < 200 || response.status() >= 300) {
      throw new Error(`Navigation returned status ${response ? response.status() : "none"}`);
    }

    const loadFinishedAt = Date.now();
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    const remaining = LONG_TASK_AFTER_LOAD_MS - (Date.now() - loadFinishedAt);
    if (remaining > 0) await page.waitForTimeout(remaining);

    const firstSnapshot = await page.evaluate(() => window.__webPerfSnapshot());
    const firstLoadRawRequests = capture.order.map((entry) => ({ ...entry }));
    const firstLoadRequests = copyRequests(
      firstLoadRawRequests,
      firstSnapshot.resources,
      "first-load",
    );

    // Waiting for the network can take longer than the window, so cut at its end.
    const longTaskWindowEnd = longTaskWindowEndMs(firstSnapshot, LONG_TASK_AFTER_LOAD_MS);
    const firstLoadLongTasks = longTasksWithin(firstSnapshot.longTasks, longTaskWindowEnd);
    const layoutShiftWindows = groupLayoutShifts(firstSnapshot.layoutShifts, LAYOUT_SHIFT_WINDOW);
    const fontRequests = firstLoadRequests
      .filter((request) => request.resourceType === "font")
      .map((request) => ({
        url: request.url,
        status: request.status,
        encodedBytes: request.encodedBytes,
        decodedBytes: request.decodedBytes,
      }));

    sample.lcpMs = firstSnapshot.lcp
      ? firstSnapshot.lcp.renderTime ?? firstSnapshot.lcp.startTime
      : null;
    sample.lcpElement = firstSnapshot.lcp?.element ?? null;
    sample.lcpCandidates = firstSnapshot.lcpCandidates ?? [];
    sample.layoutShifts = firstSnapshot.layoutShifts;
    sample.layoutShiftWindows = layoutShiftWindows;
    sample.cls = cumulativeLayoutShift(firstSnapshot.layoutShifts);
    sample.longTasks = firstLoadLongTasks;
    sample.longTaskCount = firstLoadLongTasks.length;
    sample.longTaskTimeMs = firstLoadLongTasks.reduce(
      (total, task) => total + task.duration,
      0,
    );
    sample.longTaskMaxMs = firstLoadLongTasks.reduce(
      (largest, task) => (task.duration > largest ? task.duration : largest),
      0,
    );
    sample.longTaskWindow = {
      description: LONG_TASK_WINDOW_DESCRIPTION,
      afterLoadMs: LONG_TASK_AFTER_LOAD_MS,
      startMs: 0,
      endMs: longTaskWindowEnd,
      loadEventEndMs: firstSnapshot.loadEventEnd,
    };
    sample.scriptBytes = sumEncoded(firstLoadRequests, "script");
    sample.scriptDecodedBytes = firstLoadRequests
      .filter((request) => request.resourceType === "script")
      .reduce(
        (total, request) =>
          total + (Number.isFinite(request.decodedBytes) ? request.decodedBytes : 0),
        0,
      );
    sample.imageBytes = sumEncoded(firstLoadRequests, "image");
    sample.fontRequests = fontRequests;
    sample.fontRequestCount = fontRequests.length;

    if (takeScreenshot) {
      const relativeScreenshot = path
        .join("screenshots", profile.id, `${pageSlug(pagePath)}.png`)
        .replaceAll("\\", "/");
      const screenshotPath = path.join(outputDir, relativeScreenshot);
      await mkdir(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, type: "png" });
      sample.screenshot = relativeScreenshot;
    }

    const scrollStartedAt = Date.now();
    const steps = await scrollPage(page, profile);
    await page.waitForTimeout(SCROLL_SETTLE_MS);
    const scrollDurationMs = Date.now() - scrollStartedAt;
    const afterSnapshot = await page.evaluate(() => window.__webPerfSnapshot());
    const allRequests = copyRequests(
      capture.order.map((entry) => ({ ...entry })),
      afterSnapshot.resources,
      "first-load",
    );
    const scrollRequests = allRequests.slice(firstLoadRequests.length).map((request) => ({
      ...request,
      phase: "scroll",
    }));
    sample.requests = [...copyRequests(firstLoadRawRequests, firstSnapshot.resources, "first-load"), ...scrollRequests];
    sample.scroll = {
      steps,
      durationMs: scrollDurationMs,
      loadedRequests: scrollRequests,
      finalScrollY: afterSnapshot.scrollY,
      scrollHeight: afterSnapshot.scrollHeight,
    };

    const failedRequests = [
      ...allRequests
        .filter((request) => request.error || request.status === null)
        .map((request) => ({
          url: request.url,
          resourceType: request.resourceType,
          error: request.error ?? "no response",
        })),
      ...allRequests
        .filter(
          (request) =>
            Number.isFinite(request.status) && (request.status < 200 || request.status >= 400),
        )
        .map((request) => ({
          url: request.url,
          resourceType: request.resourceType,
          status: request.status,
          error: `HTTP ${request.status}`,
        })),
    ];
    sample.failedRequests = failedRequests;

    // Browsers cancel some requests, such as link prefetches, on a normal visit.
    // Request and page errors are recorded and reported. They do not void the
    // timings of a page that loaded.
    sample.error = visitProblem(firstSnapshot);
    sample.ok = sample.error === null;
  } catch (error) {
    sample.ok = false;
    sample.error = error instanceof Error ? error.message : String(error);
  } finally {
    if (context) await context.close().catch(() => {});
    sample.durationMs = Date.now() - startedAt;
  }
  return sample;
}

function parseArguments(argv) {
  if (argv.length !== 5) {
    throw new Error(
      "Usage: node scripts/measure-web-performance.mjs <baseline-url> <candidate-url> <baseline-sha> <candidate-sha> <output-folder>",
    );
  }
  const [baselineUrl, candidateUrl, baselineSha, candidateSha, outputDir] = argv;
  for (const [label, value] of [
    ["baseline URL", baselineUrl],
    ["candidate URL", candidateUrl],
  ]) {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error(`Invalid ${label}: ${value}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error(`Invalid ${label}: ${value}`);
    }
  }
  for (const [label, value] of [
    ["baseline SHA", baselineSha],
    ["candidate SHA", candidateSha],
  ]) {
    if (!/^[0-9a-f]{40}$/.test(value)) {
      throw new Error(`Invalid ${label}: expected 40 lowercase hex characters`);
    }
  }
  return {
    baselineUrl: baselineUrl.replace(/\/+$/, ""),
    candidateUrl: candidateUrl.replace(/\/+$/, ""),
    baselineSha,
    candidateSha,
    outputDir: path.resolve(outputDir),
  };
}

function buildResultSets({ setup, baselineSha, baselineUrl, candidateSha, candidateUrl, baselineSamples, candidateSamples, generatedAt }) {
  return {
    baseline: {
      schemaVersion: 1,
      site: "baseline",
      commit: baselineSha,
      url: baselineUrl,
      generatedAt,
      setup,
      samples: baselineSamples,
    },
    candidate: {
      schemaVersion: 1,
      site: "candidate",
      commit: candidateSha,
      url: candidateUrl,
      generatedAt,
      setup,
      samples: candidateSamples,
    },
  };
}

async function main() {
  if (process.env.GITHUB_ACTIONS !== "true") {
    console.error(
      "measure-web-performance: this script runs only in GitHub Actions. Use the web-performance manual job in .github/workflows/ci.yml.",
    );
    process.exit(1);
  }

  let config;
  try {
    config = parseArguments(process.argv.slice(2));
  } catch (error) {
    console.error(`measure-web-performance: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(2);
  }

  await mkdir(config.outputDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  const setup = {
    browser: { name: "Chromium", version: "unknown" },
    runner: {
      os: process.platform,
      release: os.release(),
      arch: os.arch(),
      node: process.version,
      image: process.env.ImageOS ?? process.env.RUNNER_OS ?? null,
      githubActions: process.env.GITHUB_ACTIONS === "true",
    },
    profiles: PROFILES,
    pages: PAGES,
    candidateOnlyPages: CANDIDATE_ONLY_PAGES,
    visitsPerPage: VISITS_PER_PAGE,
    networkUnits: "bytesPerSecond",
    longTaskWindow: {
      description: LONG_TASK_WINDOW_DESCRIPTION,
      afterLoadMs: LONG_TASK_AFTER_LOAD_MS,
    },
  };

  const baselineSamples = [];
  const candidateSamples = [];
  let browser = null;
  let fatalError = null;

  const persistRaw = async () => {
    const { baseline, candidate } = buildResultSets({
      setup,
      baselineSha: config.baselineSha,
      baselineUrl: config.baselineUrl,
      candidateSha: config.candidateSha,
      candidateUrl: config.candidateUrl,
      baselineSamples,
      candidateSamples,
      generatedAt,
    });
    const raw = {
      schemaVersion: 1,
      generatedAt,
      baseline,
      candidate,
    };
    await writeFile(
      path.join(config.outputDir, "raw-samples.json"),
      `${JSON.stringify(raw, null, 2)}\n`,
      "utf8",
    );
    return { baseline, candidate };
  };

  try {
    browser = await chromium.launch({ headless: true });
    setup.browser = { name: "Chromium", version: browser.version() };

    for (const profile of PROFILES) {
      for (let visit = 1; visit <= VISITS_PER_PAGE; visit += 1) {
        for (const pagePath of PAGES) {
          if (!CANDIDATE_ONLY_PAGES.includes(pagePath)) {
            const sample = await measureVisit({
              browser,
              site: "baseline",
              pagePath,
              profile,
              visit,
              baseUrl: config.baselineUrl,
              outputDir: config.outputDir,
              takeScreenshot: false,
            });
            baselineSamples.push(sample);
            if (!sample.ok) {
              console.error(
                `visit incomplete: baseline ${profile.id} ${pagePath} visit ${visit}: ${sample.error}`,
              );
            }
            await persistRaw();
          }
          const candidateSample = await measureVisit({
            browser,
            site: "candidate",
            pagePath,
            profile,
            visit,
            baseUrl: config.candidateUrl,
            outputDir: config.outputDir,
            takeScreenshot: visit === 1,
          });
          candidateSamples.push(candidateSample);
          if (!candidateSample.ok) {
            console.error(
              `visit incomplete: candidate ${profile.id} ${pagePath} visit ${visit}: ${candidateSample.error}`,
            );
          }
          await persistRaw();
        }
      }
    }
  } catch (error) {
    fatalError = error;
    console.error(
      `measure-web-performance: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
  }

  const { baseline, candidate } = await persistRaw();
  const comparability = checkComparability(baseline, candidate);
  if (!comparability.ok) {
    for (const issue of comparability.issues) {
      console.error(`comparability: ${issue}`);
    }
  }
  const comparison = compareResultSets(baseline, candidate);
  const report = renderReport({ baseline, candidate, generatedAt });
  await writeFile(path.join(config.outputDir, "report.md"), report, "utf8");

  const incomplete = [...baselineSamples, ...candidateSamples].filter((sample) => !sample.ok);
  const flagged = comparison.filter((row) => row.status === "look into this");
  console.log(
    `measure-web-performance: recorded ${baselineSamples.length} baseline and ${candidateSamples.length} candidate visits; ${incomplete.length} incomplete; ${flagged.length} look-into-this rows.`,
  );
  console.log(`Results written to ${config.outputDir}`);

  if (fatalError || incomplete.length > 0) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main();
}

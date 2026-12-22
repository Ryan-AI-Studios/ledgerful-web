import assert from "node:assert/strict";
import test from "node:test";
import {
  COMPARISON_RULES,
  VERDICTS,
  checkComparability,
  compareResultSets,
  cumulativeLayoutShift,
  evaluateRule,
  groupLayoutShifts,
  longTaskWindowEndMs,
  longTasksWithin,
  maximum,
  median,
  minimum,
  renderReport,
  summarize,
  visitProblem,
} from "../scripts/lib/web-performance.mjs";

const profile = {
  id: "mobile",
  viewport: { width: 375, height: 812 },
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
  theme: "light",
  network: {
    downloadBytesPerSecond: 200000,
    uploadBytesPerSecond: 93750,
    latencyMs: 150,
  },
  cpuSlowdown: 4,
};

function sample(profileId, page, values = {}, extra = {}) {
  return {
    profile: profileId,
    page,
    visit: 1,
    ok: true,
    lcpMs: values.lcpMs ?? 1000,
    cls: values.cls ?? 0.02,
    longTaskTimeMs: values.longTaskTimeMs ?? 100,
    scriptBytes: values.scriptBytes ?? 50000,
    imageBytes: values.imageBytes ?? 20000,
    fontRequestCount: values.fontRequestCount ?? 0,
    requests: [],
    failedRequests: [],
    scroll: { loadedRequests: [] },
    lcpElement: { tagName: "h1", id: "hero-title", text: "Headline" },
    ...extra,
  };
}

function resultSet(site, samples, setupOverrides = {}) {
  return {
    schemaVersion: 1,
    site,
    commit: site === "baseline" ? "a".repeat(40) : "b".repeat(40),
    url: site === "baseline" ? "http://127.0.0.1:4311" : "http://127.0.0.1:4312",
    generatedAt: "2026-12-18T00:00:00.000Z",
    setup: {
      browser: { name: "Chromium", version: "140.0.0.0" },
      runner: { os: "linux", node: "v24.0.0" },
      profiles: [profile],
      pages: ["/", "/install"],
      visitsPerPage: 5,
      longTaskWindow: { description: "From navigation start until 3000 ms after load" },
      ...setupOverrides,
    },
    samples,
  };
}

test("median, minimum and maximum ignore missing values and never become zero", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([5, Number.NaN, "x", null]), 5);
  assert.equal(median([]), null);
  assert.equal(minimum([4, 2, 9]), 2);
  assert.equal(minimum([]), null);
  assert.equal(maximum([4, 2, 9]), 9);
  assert.equal(maximum([]), null);
  assert.deepEqual(summarize([]), {
    count: 0,
    median: null,
    minimum: null,
    maximum: null,
  });
  assert.deepEqual(summarize([10, 30, 20]), {
    count: 3,
    median: 20,
    minimum: 10,
    maximum: 30,
  });
});

test("layout shifts group into 1 s gap and 5 s cap session windows", () => {
  const shifts = [
    { startTime: 2100, value: 0.05 },
    { startTime: 0, value: 0.04 },
    { startTime: 900, value: 0.02 },
    { startTime: 7000, value: 0.03 },
  ];
  const windows = groupLayoutShifts(shifts);
  assert.equal(windows.length, 3);
  assert.equal(windows[0].value, 0.06);
  assert.equal(windows[1].value, 0.05);
  assert.equal(windows[2].value, 0.03);
  assert.equal(cumulativeLayoutShift(shifts), 0.06);
  assert.equal(cumulativeLayoutShift([]), 0);

  const gapBoundary = groupLayoutShifts([
    { startTime: 0, value: 0.01 },
    { startTime: 999, value: 0.02 },
    { startTime: 1998, value: 0.04 },
  ]);
  assert.equal(gapBoundary.length, 1);
  assert.equal(gapBoundary[0].value, 0.07);
  assert.equal(
    groupLayoutShifts([
      { startTime: 0, value: 0.01 },
      { startTime: 1000, value: 0.02 },
    ]).length,
    2,
  );

  const capBoundary = groupLayoutShifts([
    { startTime: 0, value: 0.01 },
    { startTime: 900, value: 0.01 },
    { startTime: 1800, value: 0.01 },
    { startTime: 2700, value: 0.01 },
    { startTime: 3600, value: 0.01 },
    { startTime: 4500, value: 0.01 },
    { startTime: 5400, value: 0.02 },
  ]);
  assert.equal(capBoundary.length, 2);
  assert.ok(Math.abs(capBoundary[0].value - 0.06) < 1e-12);
  assert.equal(capBoundary[1].value, 0.02);
});

test("largest paint looks into a change only when both 15% and 300 ms are exceeded", () => {
  const rule = COMPARISON_RULES.largestPaint;
  assert.equal(evaluateRule(rule, 1000, 1150).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 1000, 1200).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 1000, 1299).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 1000, 1300).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 1000, 1301).status, VERDICTS.LOOK);
  assert.equal(evaluateRule(rule, 5000, 5301).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 5000, 5801).status, VERDICTS.LOOK);
});

test("layout shift looks into a value above 0.10 or an increase above 0.03", () => {
  const rule = COMPARISON_RULES.layoutShift;
  assert.equal(evaluateRule(rule, 0.07, 0.1).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 0.05, 0.08).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 0.1, 0.13).status, VERDICTS.LOOK);
  assert.equal(evaluateRule(rule, 0.1, 0.1301).status, VERDICTS.LOOK);
  assert.equal(evaluateRule(rule, 0.05, 0.0801).status, VERDICTS.LOOK);
  assert.equal(evaluateRule(rule, 0.02, 0.1001).status, VERDICTS.LOOK);
  assert.equal(evaluateRule(rule, 0.95, 0.96).status, VERDICTS.LOOK);
});

test("long-task time looks into a change only when both 20% and 50 ms are exceeded", () => {
  const rule = COMPARISON_RULES.longTask;
  assert.equal(evaluateRule(rule, 100, 120).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 100, 149).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 100, 150).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 100, 151).status, VERDICTS.LOOK);
  assert.equal(evaluateRule(rule, 1000, 1150).status, VERDICTS.WITHIN);
  assert.equal(evaluateRule(rule, 1000, 1251).status, VERDICTS.LOOK);
});

test("comparison uses medians and reports each rule per profile and page", () => {
  const baseline = resultSet("baseline", [
    sample("mobile", "/", { lcpMs: 900, cls: 0.01, longTaskTimeMs: 80 }, { visit: 1 }),
    sample("mobile", "/", { lcpMs: 1000, cls: 0.02, longTaskTimeMs: 100 }, { visit: 2 }),
    sample("mobile", "/", { lcpMs: 1100, cls: 0.03, longTaskTimeMs: 120 }, { visit: 3 }),
    sample("mobile", "/install", { lcpMs: 1000, cls: 0.02, longTaskTimeMs: 100 }),
  ]);
  const candidate = resultSet("candidate", [
    sample("mobile", "/", { lcpMs: 1300, cls: 0.13, longTaskTimeMs: 170 }, { visit: 1 }),
    sample("mobile", "/", { lcpMs: 1400, cls: 0.14, longTaskTimeMs: 180 }, { visit: 2 }),
    sample("mobile", "/", { lcpMs: 1500, cls: 0.02, longTaskTimeMs: 100 }, { visit: 3 }),
    sample("mobile", "/install", { lcpMs: 1000, cls: 0.02, longTaskTimeMs: 100 }),
  ]);
  const rows = compareResultSets(baseline, candidate);
  const find = (page, metric) => rows.find((row) => row.page === page && row.metric === metric);
  assert.equal(find("/", "lcpMs").baseline, 1000);
  assert.equal(find("/", "lcpMs").candidate, 1400);
  assert.equal(find("/", "lcpMs").status, VERDICTS.LOOK);
  assert.equal(find("/", "cls").status, VERDICTS.LOOK);
  assert.equal(find("/", "longTaskTimeMs").status, VERDICTS.LOOK);
  assert.equal(find("/install", "lcpMs").status, VERDICTS.WITHIN);
  assert.equal(find("/install", "cls").status, VERDICTS.WITHIN);
  assert.equal(find("/install", "longTaskTimeMs").status, VERDICTS.WITHIN);
});

test("a missing page is no counterpart, never zero, in rows and in the report", () => {
  const baseline = resultSet("baseline", [
    sample("mobile", "/", { lcpMs: 1000, cls: 0.02, longTaskTimeMs: 100 }),
  ], { pages: ["/", "/install", "/docs/change-review"] });
  const candidate = resultSet("candidate", [
    sample("mobile", "/", { lcpMs: 1400, cls: 0.13, longTaskTimeMs: 170 }),
    sample("mobile", "/docs/change-review", { lcpMs: 900, cls: 0.01, longTaskTimeMs: 20 }),
  ], { pages: ["/", "/install", "/docs/change-review"] });

  assert.deepEqual(checkComparability(baseline, candidate), { ok: true, issues: [] });
  const rows = compareResultSets(baseline, candidate);
  const missing = rows.filter((row) => row.page === "/docs/change-review");
  assert.equal(missing.length, 3);
  for (const row of missing) {
    assert.equal(row.status, VERDICTS.NO_COUNTERPART);
    assert.equal(row.baseline, null);
    assert.equal(row.candidate, row.metric === "cls" ? 0.01 : row.metric === "lcpMs" ? 900 : 20);
    assert.equal(row.delta, null);
    assert.equal(row.baselineSummary.count, 0);
    assert.equal(row.baselineSummary.median, null);
  }
  const installRows = rows.filter((row) => row.page === "/install");
  assert.ok(installRows.every((row) => row.status === VERDICTS.NO_COUNTERPART));

  const report = renderReport({
    baseline,
    candidate,
    generatedAt: "2026-12-18T00:00:00.000Z",
  });
  assert.match(report, /look into this/);
  assert.match(report, /no counterpart/);
  assert.match(
    report,
    /\| mobile \| `\/docs\/change-review` \| Largest paint \| no counterpart \| 900 ms \(900 ms to 900 ms\) \| no counterpart \| no counterpart \|/,
  );
  assert.match(
    report,
    /\| mobile \| `\/install` \| Largest paint \| no counterpart \| no counterpart \| no counterpart \| no counterpart \|/,
  );
  assert.doesNotMatch(report, /0 recorded/);
  assert.doesNotMatch(report, /failed/i);
});

test("report shows medians, ranges and never uses the word failed", () => {
  const baseline = resultSet("baseline", [
    sample("mobile", "/", { lcpMs: 900, cls: 0.01, longTaskTimeMs: 80 }, { visit: 1 }),
    sample("mobile", "/", { lcpMs: 1000, cls: 0.02, longTaskTimeMs: 100 }, { visit: 2 }),
    sample("mobile", "/", { lcpMs: 1100, cls: 0.03, longTaskTimeMs: 120 }, { visit: 3 }),
    sample("mobile", "/install", { lcpMs: 1000, cls: 0.02, longTaskTimeMs: 100 }),
  ]);
  const candidate = resultSet("candidate", [
    sample("mobile", "/", { lcpMs: 1300, cls: 0.02, longTaskTimeMs: 100 }, { visit: 1 }),
    sample("mobile", "/", { lcpMs: 1400, cls: 0.13, longTaskTimeMs: 170 }, { visit: 2 }),
    sample("mobile", "/", { lcpMs: 1500, cls: 0.02, longTaskTimeMs: 100 }, { visit: 3 }),
    sample("mobile", "/install", { lcpMs: 1000, cls: 0.02, longTaskTimeMs: 100 }),
  ]);
  const report = renderReport({ baseline, candidate });
  assert.match(report, /1000 ms \(900 ms to 1100 ms\)/);
  assert.match(report, /1400 ms \(1300 ms to 1500 ms\)/);
  assert.match(report, /look into this/);
  assert.match(report, /within rules/);
  assert.doesNotMatch(report, /failed/i);
  assert.doesNotMatch(report, /TBT|Lighthouse/i);
});

test("comparability checks browser, profiles and page list", () => {
  const baseline = resultSet("baseline", [sample("mobile", "/")]);
  const candidate = resultSet("candidate", [sample("mobile", "/")]);
  assert.deepEqual(checkComparability(baseline, candidate), { ok: true, issues: [] });

  const otherBrowser = resultSet("candidate", [sample("mobile", "/")], {
    browser: { name: "Chromium", version: "141.0.0.0" },
  });
  assert.equal(checkComparability(baseline, otherBrowser).ok, false);
  assert.match(checkComparability(baseline, otherBrowser).issues[0], /browser differs/);

  const otherProfile = resultSet("candidate", [sample("mobile", "/")], {
    profiles: [{ ...profile, cpuSlowdown: 2 }],
  });
  assert.equal(checkComparability(baseline, otherProfile).ok, false);
  assert.match(checkComparability(baseline, otherProfile).issues[0], /profile list differs/);

  const otherPages = resultSet("candidate", [sample("mobile", "/")], {
    pages: ["/", "/install", "/architecture"],
  });
  assert.equal(checkComparability(baseline, otherPages).ok, false);
  assert.match(checkComparability(baseline, otherPages).issues[0], /page list differs/);

  const missingSetup = { samples: [] };
  assert.equal(checkComparability(baseline, missingSetup).ok, false);
});

test("a visit whose metrics nobody observed is never counted as zero", () => {
  const good = { unobserved: [], lcp: { startTime: 900 }, loadEventEnd: 1200 };
  assert.equal(visitProblem(good), null);
  assert.match(visitProblem({ ...good, unobserved: ["layout-shift"] }), /layout-shift/);
  assert.match(visitProblem({ ...good, lcp: null }), /largest paint/);
  for (const loadEventEnd of [null, 0]) assert.match(visitProblem({ ...good, loadEventEnd }), /load event/);
});

test("the absolute layout shift limit also applies to a page without a baseline", () => {
  const rule = COMPARISON_RULES.layoutShift;
  assert.equal(evaluateRule(rule, null, 0.5).status, VERDICTS.LOOK);
  assert.equal(evaluateRule(rule, null, 0.1).status, VERDICTS.NO_COUNTERPART);
  assert.equal(evaluateRule(rule, null, null).status, VERDICTS.NO_COUNTERPART);
});

test("long tasks after the stated window are not counted, however late the snapshot is", () => {
  const tasks = [{ startTime: 900 }, { startTime: 4000 }, { startTime: 4001 }, { startTime: 9000 }];
  const slowNetwork = longTaskWindowEndMs({ now: 16000, loadEventEnd: 1000 }, 3000);
  assert.equal(slowNetwork, 4000);
  assert.deepEqual(longTasksWithin(tasks, slowNetwork).map((task) => task.startTime), [900, 4000]);
  assert.equal(longTaskWindowEndMs({ now: 3500, loadEventEnd: 1000 }, 3000), 3500);
  assert.equal(longTaskWindowEndMs({ now: 3500, loadEventEnd: null }, 3000), 3500);
});

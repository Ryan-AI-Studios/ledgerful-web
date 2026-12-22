/**
 * Pure web-performance helpers for track 0677.
 *
 * This module has no browser and no file-system access. It turns raw visit
 * samples into medians and ranges, groups layout shifts into session windows,
 * compares two result sets against the recorded decision rules, checks that
 * both runs used the same setup, and renders the Markdown report.
 */

export const LAYOUT_SHIFT_WINDOW = Object.freeze({
  gapMs: 1000,
  capMs: 5000,
});

/**
 * Decision rules for the hand comparison. The thresholds are data so tests can
 * exercise boundary values without changing the report wording.
 */
export const COMPARISON_RULES = Object.freeze({
  largestPaint: Object.freeze({
    metric: "lcpMs",
    label: "Largest paint",
    unit: "ms",
    relativeIncrease: 0.15,
    absoluteIncrease: 300,
  }),
  layoutShift: Object.freeze({
    metric: "cls",
    label: "Layout shift",
    unit: "",
    absoluteMax: 0.1,
    absoluteIncrease: 0.03,
  }),
  longTask: Object.freeze({
    metric: "longTaskTimeMs",
    label: "Long-task time",
    unit: "ms",
    relativeIncrease: 0.2,
    absoluteIncrease: 50,
  }),
});

export const VERDICTS = Object.freeze({
  LOOK: "look into this",
  WITHIN: "within rules",
  NO_COUNTERPART: "no counterpart",
});

const EPSILON = 1e-9;

function finiteValues(values) {
  if (!Array.isArray(values)) return [];
  return values.filter((value) => typeof value === "number" && Number.isFinite(value));
}

/** Return the median of the finite numbers, or null when there are none. */
export function median(values) {
  const numbers = finiteValues(values).slice().sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  const middle = Math.floor(numbers.length / 2);
  if (numbers.length % 2 === 1) return numbers[middle];
  return (numbers[middle - 1] + numbers[middle]) / 2;
}

/** Return the minimum of the finite numbers, or null when there are none. */
export function minimum(values) {
  const numbers = finiteValues(values);
  if (numbers.length === 0) return null;
  return numbers.reduce((low, value) => (value < low ? value : low), numbers[0]);
}

/** Return the maximum of the finite numbers, or null when there are none. */
export function maximum(values) {
  const numbers = finiteValues(values);
  if (numbers.length === 0) return null;
  return numbers.reduce((high, value) => (value > high ? value : high), numbers[0]);
}

/** Summarize a sample list without converting missing data to zero. */
export function summarize(values) {
  const numbers = finiteValues(values);
  return {
    count: numbers.length,
    median: median(numbers),
    minimum: minimum(numbers),
    maximum: maximum(numbers),
  };
}

/**
 * Group layout-shift entries into session windows.
 *
 * Each entry has a startTime and value in milliseconds. A window continues
 * while the next shift is less than 1 s after the previous shift and less than
 * 5 s after the first shift of the window.
 */
export function groupLayoutShifts(shifts, options = {}) {
  const gapMs = Number.isFinite(options.gapMs) ? options.gapMs : LAYOUT_SHIFT_WINDOW.gapMs;
  const capMs = Number.isFinite(options.capMs) ? options.capMs : LAYOUT_SHIFT_WINDOW.capMs;
  const entries = (Array.isArray(shifts) ? shifts : [])
    .map((entry, index) => ({
      startTime: entry?.startTime,
      value: entry?.value,
      index,
    }))
    .filter(
      (entry) =>
        typeof entry.startTime === "number" &&
        Number.isFinite(entry.startTime) &&
        typeof entry.value === "number" &&
        Number.isFinite(entry.value),
    )
    .sort((a, b) => a.startTime - b.startTime || a.index - b.index);

  const windows = [];
  let current = null;
  for (const entry of entries) {
    const startsNewWindow =
      current === null ||
      entry.startTime - current.lastStartTime >= gapMs ||
      entry.startTime - current.startTime >= capMs;
    if (startsNewWindow) {
      current = {
        startTime: entry.startTime,
        endTime: entry.startTime,
        lastStartTime: entry.startTime,
        value: 0,
        entries: 0,
      };
      windows.push(current);
    }
    current.value += entry.value;
    current.endTime = entry.startTime;
    current.lastStartTime = entry.startTime;
    current.entries += 1;
  }

  return windows.map(({ startTime, endTime, value, entries: count }) => ({
    startTime,
    endTime,
    value,
    entries: count,
  }));
}

/** End of the long-task window: a fixed time after load, or the snapshot if that came first. */
export function longTaskWindowEndMs({ now, loadEventEnd }, afterLoadMs) {
  if (!Number.isFinite(loadEventEnd) || loadEventEnd <= 0) return now;
  return Math.min(now, loadEventEnd + afterLoadMs);
}

/** Why a visit cannot be used, or null. A metric nobody observed must never read as zero. */
export function visitProblem({ unobserved, lcp, loadEventEnd }) {
  if (unobserved.length > 0) return `The browser cannot observe: ${unobserved.join(", ")}`;
  if (!lcp) return "No largest paint was reported";
  if (!Number.isFinite(loadEventEnd) || loadEventEnd <= 0) return "No load event time was reported";
  return null;
}

/** Long tasks that start inside the window. */
export function longTasksWithin(tasks, endMs) {
  return tasks.filter((task) => task.startTime <= endMs);
}

/** Standard session-window layout shift: the largest session window total. */
export function cumulativeLayoutShift(shifts) {
  return groupLayoutShifts(shifts).reduce(
    (largest, window) => (window.value > largest ? window.value : largest),
    0,
  );
}

function percentText(ratio) {
  return `${Number((ratio * 100).toFixed(2))}%`;
}

function numberText(value) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}

/** Plain-language decision rule used in the Markdown report. */
export function describeRule(rule) {
  if (!rule) return "";
  const unitSuffix = rule.unit ? ` ${rule.unit}` : "";
  if (Number.isFinite(rule.relativeIncrease) && Number.isFinite(rule.absoluteIncrease)) {
    return `look into this when the candidate median is more than ${percentText(
      rule.relativeIncrease,
    )} and more than ${numberText(rule.absoluteIncrease)}${unitSuffix} above the baseline`;
  }
  const parts = [];
  if (Number.isFinite(rule.absoluteMax)) {
    parts.push(`the candidate median is above ${numberText(rule.absoluteMax)}`);
  }
  if (Number.isFinite(rule.absoluteIncrease)) {
    parts.push(
      `the candidate median is more than ${numberText(
        rule.absoluteIncrease,
      )}${unitSuffix} above the baseline`,
    );
  }
  return `look into this when ${parts.join(" or ")}`;
}

function metricValueText(rule, value) {
  if (!Number.isFinite(value)) return VERDICTS.NO_COUNTERPART;
  if (rule.unit === "ms") return `${numberText(value)} ms`;
  return value.toFixed(4);
}

/**
 * Apply one rule to a pair of medians.
 * A missing side is "no counterpart", never zero.
 */
export function evaluateRule(rule, baselineValue, candidateValue) {
  const hasBaseline = typeof baselineValue === "number" && Number.isFinite(baselineValue);
  const hasCandidate = typeof candidateValue === "number" && Number.isFinite(candidateValue);
  const base = hasBaseline ? baselineValue : null;
  const candidate = hasCandidate ? candidateValue : null;
  if (!hasBaseline || !hasCandidate) {
    // An absolute limit needs no baseline, so it still applies to a new page.
    if (hasCandidate && Number.isFinite(rule.absoluteMax) && candidateValue - rule.absoluteMax > EPSILON) {
      return {
        metric: rule.metric,
        label: rule.label,
        baseline: base,
        candidate,
        delta: null,
        status: VERDICTS.LOOK,
        reason: `candidate ${metricValueText(rule, candidateValue)} is above ${numberText(rule.absoluteMax)}`,
        threshold: describeRule(rule),
      };
    }
    return {
      metric: rule.metric,
      label: rule.label,
      baseline: base,
      candidate,
      delta: null,
      status: VERDICTS.NO_COUNTERPART,
      reason: VERDICTS.NO_COUNTERPART,
      threshold: describeRule(rule),
    };
  }

  const delta = candidateValue - baselineValue;
  let look = false;
  const reasons = [];

  if (Number.isFinite(rule.absoluteMax) && candidateValue - rule.absoluteMax > EPSILON) {
    look = true;
    reasons.push(
      `candidate ${metricValueText(rule, candidateValue)} is above ${numberText(rule.absoluteMax)}`,
    );
  }

  if (
    Number.isFinite(rule.relativeIncrease) &&
    Number.isFinite(rule.absoluteIncrease)
  ) {
    const relativeLimit = baselineValue * (1 + rule.relativeIncrease);
    const absoluteLimit = baselineValue + rule.absoluteIncrease;
    if (
      candidateValue - relativeLimit > EPSILON &&
      candidateValue - absoluteLimit > EPSILON
    ) {
      look = true;
      reasons.push(
        `candidate is above both the ${percentText(rule.relativeIncrease)} and ${
          numberText(rule.absoluteIncrease)
        } ${rule.unit} increase thresholds`,
      );
    }
  } else if (Number.isFinite(rule.absoluteIncrease)) {
    const absoluteLimit = baselineValue + rule.absoluteIncrease;
    if (candidateValue - absoluteLimit > EPSILON) {
      look = true;
      reasons.push(
        `candidate is more than ${numberText(rule.absoluteIncrease)}${
          rule.unit ? ` ${rule.unit}` : ""
        } above the baseline`,
      );
    }
  }

  return {
    metric: rule.metric,
    label: rule.label,
    baseline: base,
    candidate,
    delta,
    status: look ? VERDICTS.LOOK : VERDICTS.WITHIN,
    reason: look ? reasons.join("; ") : VERDICTS.WITHIN,
    threshold: describeRule(rule),
  };
}

function profileIds(resultSet) {
  const ids = [];
  const profiles = resultSet?.setup?.profiles;
  if (Array.isArray(profiles)) {
    for (const profile of profiles) {
      const id = typeof profile === "string" ? profile : profile?.id;
      if (typeof id === "string" && !ids.includes(id)) ids.push(id);
    }
  }
  for (const sample of Array.isArray(resultSet?.samples) ? resultSet.samples : []) {
    if (typeof sample?.profile === "string" && !ids.includes(sample.profile)) {
      ids.push(sample.profile);
    }
  }
  return ids;
}

function configuredPages(resultSet) {
  const pages = [];
  const setupPages = resultSet?.setup?.pages;
  if (Array.isArray(setupPages)) {
    for (const page of setupPages) {
      if (typeof page === "string" && !pages.includes(page)) pages.push(page);
    }
  }
  return pages;
}

function allPages(resultSet) {
  const pages = configuredPages(resultSet);
  for (const sample of Array.isArray(resultSet?.samples) ? resultSet.samples : []) {
    if (typeof sample?.page === "string" && !pages.includes(sample.page)) {
      pages.push(sample.page);
    }
  }
  return pages;
}

function valuesFor(resultSet, profile, page, metric) {
  const samples = Array.isArray(resultSet?.samples) ? resultSet.samples : [];
  return samples
    .filter(
      (sample) =>
        sample &&
        sample.profile === profile &&
        sample.page === page &&
        sample.ok !== false &&
        typeof sample[metric] === "number" &&
        Number.isFinite(sample[metric]),
    )
    .map((sample) => sample[metric]);
}

/**
 * Compare two result sets. Returns one row per profile, page and rule.
 * A page or metric absent from one side is reported as "no counterpart".
 */
export function compareResultSets(baseline, candidate, options = {}) {
  const rules = options.rules ?? COMPARISON_RULES;
  const ruleList = Array.isArray(rules) ? rules : Object.values(rules);
  const profiles = profileIds(baseline);
  for (const id of profileIds(candidate)) {
    if (!profiles.includes(id)) profiles.push(id);
  }
  const pages = allPages(baseline);
  for (const page of allPages(candidate)) {
    if (!pages.includes(page)) pages.push(page);
  }

  const rows = [];
  for (const profile of profiles) {
    for (const page of pages) {
      for (const rule of ruleList) {
        const baselineValues = valuesFor(baseline, profile, page, rule.metric);
        const candidateValues = valuesFor(candidate, profile, page, rule.metric);
        const baselineSummary = summarize(baselineValues);
        const candidateSummary = summarize(candidateValues);
        const decision = evaluateRule(
          rule,
          baselineSummary.median,
          candidateSummary.median,
        );
        rows.push({
          profile,
          page,
          ...decision,
          baselineSummary,
          candidateSummary,
        });
      }
    }
  }
  return rows;
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    const entries = Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]);
    return Object.fromEntries(entries);
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonical(value));
}

function sortedUnique(values) {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

/**
 * Check that two result sets used the same browser, profiles and page list.
 */
export function checkComparability(first, second) {
  const issues = [];

  const browserA = first?.setup?.browser;
  const browserB = second?.setup?.browser;
  if (!browserA || !browserB) {
    issues.push("browser details are missing from one or both result sets");
  } else if (canonicalJson(browserA) !== canonicalJson(browserB)) {
    issues.push(
      `browser differs: ${browserA.name ?? "unknown"} ${browserA.version ?? ""}`.trim() +
        ` and ${browserB.name ?? "unknown"} ${browserB.version ?? ""}`.trim(),
    );
  }

  const profilesA = first?.setup?.profiles;
  const profilesB = second?.setup?.profiles;
  if (!Array.isArray(profilesA) || !Array.isArray(profilesB)) {
    issues.push("profile details are missing from one or both result sets");
  } else {
    const sortProfiles = (profiles) =>
      [...profiles].sort((a, b) =>
        String(a?.id ?? a).localeCompare(String(b?.id ?? b)),
      );
    if (canonicalJson(sortProfiles(profilesA)) !== canonicalJson(sortProfiles(profilesB))) {
      issues.push(
        `profile list differs: ${profileIds(first).join(", ") || "none"} and ${
          profileIds(second).join(", ") || "none"
        }`,
      );
    }
  }

  const pagesA = first?.setup?.pages;
  const pagesB = second?.setup?.pages;
  if (!Array.isArray(pagesA) || !Array.isArray(pagesB)) {
    issues.push("page list is missing from one or both result sets");
  } else if (canonicalJson(sortedUnique(pagesA)) !== canonicalJson(sortedUnique(pagesB))) {
    issues.push(
      `page list differs: ${sortedUnique(pagesA).join(", ")} and ${sortedUnique(
        pagesB,
      ).join(", ")}`,
    );
  }

  return { ok: issues.length === 0, issues };
}

function formatMs(value) {
  if (!Number.isFinite(value)) return VERDICTS.NO_COUNTERPART;
  const rounded = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return `${rounded} ms`;
}

function formatMetric(rule, value) {
  if (!Number.isFinite(value)) return VERDICTS.NO_COUNTERPART;
  if (rule.unit === "ms") return formatMs(value);
  return value.toFixed(4);
}

function formatRange(rule, summary) {
  if (!summary || summary.count === 0 || !Number.isFinite(summary.median)) {
    return VERDICTS.NO_COUNTERPART;
  }
  return `${formatMetric(rule, summary.median)} (${formatMetric(rule, summary.minimum)} to ${formatMetric(
    rule,
    summary.maximum,
  )})`;
}

function formatDelta(rule, row) {
  if (!Number.isFinite(row.baseline) || !Number.isFinite(row.candidate)) {
    return VERDICTS.NO_COUNTERPART;
  }
  const delta = row.candidate - row.baseline;
  const sign = delta > 0 ? "+" : "";
  if (rule.unit === "ms") {
    const relative =
      row.baseline > 0 ? ` (${sign}${((delta / row.baseline) * 100).toFixed(1)}%)` : "";
    return `${sign}${formatMs(delta)}${relative}`;
  }
  return `${sign}${delta.toFixed(4)}`;
}

function formatBytes(value) {
  if (!Number.isFinite(value)) return VERDICTS.NO_COUNTERPART;
  const rounded = Math.round(value);
  return `${rounded} B (${(rounded / 1024).toFixed(1)} KiB)`;
}

function formatRangeBytes(summary) {
  if (!summary || summary.count === 0 || !Number.isFinite(summary.median)) {
    return VERDICTS.NO_COUNTERPART;
  }
  return `${formatBytes(summary.median)} (${formatBytes(summary.minimum)} to ${formatBytes(
    summary.maximum,
  )})`;
}

function formatMbps(bytesPerSecond) {
  if (!Number.isFinite(bytesPerSecond)) return "unknown";
  return `${((bytesPerSecond * 8) / 1_000_000).toFixed(2)} Mbps (${bytesPerSecond} B/s)`;
}

function describeLcpElement(element) {
  if (!element) return "unknown";
  if (typeof element === "string") return element;
  const tag = String(element.tagName ?? element.tag ?? "element").toLowerCase();
  const id = element.id ? `#${element.id}` : "";
  const text = String(element.text ?? "").replace(/\s+/g, " ").trim();
  const src = element.src ? ` src=${element.src}` : "";
  return `${tag}${id}${src}${text ? ` "${text.slice(0, 60)}"` : ""}`;
}

function modeOfStrings(values) {
  const counts = new Map();
  for (const value of values) {
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

function samplesFor(resultSet, profile, page) {
  const samples = Array.isArray(resultSet?.samples) ? resultSet.samples : [];
  return samples.filter(
    (sample) => sample && sample.profile === profile && sample.page === page,
  );
}

function visitsCell(samples) {
  if (samples.length === 0) return VERDICTS.NO_COUNTERPART;
  const complete = samples.filter((sample) => sample.ok !== false).length;
  return `${complete} of ${samples.length} complete`;
}

function scrollLoadedCell(samples) {
  if (samples.length === 0) return VERDICTS.NO_COUNTERPART;
  const byUrl = new Map();
  for (const sample of samples) {
    const loaded = sample.scroll?.loadedRequests;
    if (!Array.isArray(loaded)) continue;
    for (const request of loaded) {
      if (!request?.url) continue;
      const previous = byUrl.get(request.url);
      const bytes = Number.isFinite(request.encodedBytes)
        ? request.encodedBytes
        : Number.isFinite(request.bytes)
          ? request.bytes
          : null;
      if (previous === undefined) {
        byUrl.set(request.url, bytes);
      } else if (previous === null && bytes !== null) {
        byUrl.set(request.url, bytes);
      }
    }
  }
  if (byUrl.size === 0) return "None";
  return [...byUrl.entries()]
    .map(([url, bytes]) => `${url} (${Number.isFinite(bytes) ? `${bytes} B` : "size unknown"})`)
    .join("<br>");
}

/**
 * Render the comparison report as Markdown.
 * Decision wording is always "look into this", "within rules" or
 * "no counterpart".
 */
export function renderReport({
  baseline,
  candidate,
  rules = COMPARISON_RULES,
  generatedAt,
} = {}) {
  const comparability = checkComparability(baseline, candidate);
  const rows = compareResultSets(baseline, candidate, { rules });
  const ruleList = Array.isArray(rules) ? rules : Object.values(rules);
  const profiles = [];
  for (const source of [baseline, candidate]) {
    const configured = Array.isArray(source?.setup?.profiles) ? source.setup.profiles : [];
    for (const profile of configured) {
      const id = typeof profile === "string" ? profile : profile?.id;
      if (id && !profiles.some((entry) => entry.id === id)) {
        profiles.push({ id, profile });
      }
    }
    for (const id of profileIds(source)) {
      if (!profiles.some((entry) => entry.id === id)) profiles.push({ id, profile: { id } });
    }
  }
  const pages = [];
  for (const source of [baseline, candidate]) {
    for (const page of allPages(source)) {
      if (!pages.includes(page)) pages.push(page);
    }
  }
  const baselineSetup = baseline?.setup ?? {};
  const candidateSetup = candidate?.setup ?? {};
  const browser = candidateSetup.browser ?? baselineSetup.browser ?? {};
  const runner = candidateSetup.runner ?? baselineSetup.runner ?? {};
  const runnerText = [
    runner.os ?? runner.platform,
    runner.release,
    runner.arch,
    runner.image ?? runner.imageOs,
    runner.node ?? runner.nodeVersion,
  ]
    .filter(Boolean)
    .join(", ");

  const lines = [];
  lines.push("# Web performance comparison");
  lines.push("");
  lines.push(`Generated: ${generatedAt ?? candidate?.generatedAt ?? baseline?.generatedAt ?? "unknown"}`);
  lines.push("");
  lines.push(`- Baseline: \`${baseline?.commit ?? "unknown"}\` at ${baseline?.url ?? "unknown"}`);
  lines.push(`- Candidate: \`${candidate?.commit ?? "unknown"}\` at ${candidate?.url ?? "unknown"}`);
  lines.push("");

  lines.push("## Setup");
  lines.push("");
  lines.push("| Item | Value |");
  lines.push("| --- | --- |");
  lines.push(`| Browser | ${browser.name ?? "unknown"} ${browser.version ?? ""}`.trim() + " |");
  lines.push(`| Runner | ${runnerText || "unknown"} |`);
  lines.push(`| Pages | ${pages.map((page) => `\`${page}\``).join(", ")} |`);
  lines.push(
    `| Visits per page and profile | ${baselineSetup.visitsPerPage ?? candidateSetup.visitsPerPage ?? "unknown"} |`,
  );
  lines.push(
    `| Long-task window | ${
      candidateSetup.longTaskWindow?.description ??
      baselineSetup.longTaskWindow?.description ??
      "unknown"
    } |`,
  );
  lines.push("| Sizes | Transferred bytes from network responses, time in milliseconds |");
  lines.push("");

  lines.push("### Profiles");
  lines.push("");
  lines.push(
    "| Profile | Viewport | Scale | Touch | Theme | Download | Upload | Delay | CPU slowdown |",
  );
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const { id, profile } of profiles) {
    const viewport = profile.viewport
      ? `${profile.viewport.width} x ${profile.viewport.height}`
      : "unknown";
    lines.push(
      `| ${id} | ${viewport} | ${profile.deviceScaleFactor ?? "unknown"} | ${
        profile.hasTouch ? "yes" : "no"
      } | ${profile.theme ?? "unknown"} | ${formatMbps(
        profile.network?.downloadBytesPerSecond,
      )} | ${formatMbps(profile.network?.uploadBytesPerSecond)} | ${
        profile.network?.latencyMs ?? "unknown"
      } ms | ${profile.cpuSlowdown ?? "unknown"}x |`,
    );
  }
  lines.push("");

  lines.push("## Comparability");
  lines.push("");
  if (comparability.ok) {
    lines.push("Both runs used the same browser, profiles and page list.");
  } else {
    lines.push("The two runs are not fully comparable:");
    lines.push("");
    for (const issue of comparability.issues) lines.push(`- ${issue}`);
  }
  lines.push("");

  lines.push("## Decision rules");
  lines.push("");
  lines.push("| Metric | Rule |");
  lines.push("| --- | --- |");
  for (const rule of ruleList) lines.push(`| ${rule.label} | ${describeRule(rule)} |`);
  lines.push("");

  lines.push("## Medians and ranges");
  lines.push("");
  lines.push(
    "| Profile | Page | Metric | Baseline median (min to max) | Candidate median (min to max) | Change | Result |",
  );
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  const ruleByMetric = new Map(ruleList.map((rule) => [rule.metric, rule]));
  for (const row of rows) {
    const rule = ruleByMetric.get(row.metric) ?? { unit: "" };
    lines.push(
      `| ${row.profile} | \`${row.page}\` | ${row.label} | ${formatRange(
        rule,
        row.baselineSummary,
      )} | ${formatRange(rule, row.candidateSummary)} | ${formatDelta(rule, row)} | ${
        row.status
      } |`,
    );
  }
  lines.push("");

  lines.push("## Other measurements");
  lines.push("");
  lines.push(
    "| Profile | Page | Site | Script bytes median (min to max) | Image bytes median (min to max) | Font requests median | LCP element | Visits | Request errors |",
  );
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const { id: profileId } of profiles) {
    for (const page of pages) {
      const baselineSamples = samplesFor(baseline, profileId, page);
      const candidateSamples = samplesFor(candidate, profileId, page);
      const entries = [
        { label: "baseline", samples: baselineSamples },
        { label: "candidate", samples: candidateSamples },
      ];
      if (
        baselineSamples.length === 0 &&
        candidateSamples.length === 0
      ) {
        lines.push(
          `| ${profileId} | \`${page}\` | baseline | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} |`,
        );
        continue;
      }
      for (const entry of entries) {
        if (entry.samples.length === 0) {
          lines.push(
            `| ${profileId} | \`${page}\` | ${entry.label} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} | ${VERDICTS.NO_COUNTERPART} |`,
          );
          continue;
        }
        const completeSamples = entry.samples.filter((sample) => sample.ok !== false);
        const script = summarize(completeSamples.map((sample) => sample.scriptBytes));
        const image = summarize(completeSamples.map((sample) => sample.imageBytes));
        const fonts = summarize(
          completeSamples.map((sample) =>
            Number.isFinite(sample.fontRequestCount)
              ? sample.fontRequestCount
              : Array.isArray(sample.fontRequests)
                ? sample.fontRequests.length
                : null,
          ),
        );
        const lcpElement = modeOfStrings(
          completeSamples.map((sample) => describeLcpElement(sample.lcpElement)),
        );
        const requestErrors = completeSamples.reduce(
          (total, sample) =>
            total +
            (Array.isArray(sample.failedRequests) ? sample.failedRequests.length : 0),
          0,
        );
        lines.push(
          `| ${profileId} | \`${page}\` | ${entry.label} | ${formatRangeBytes(
            script,
          )} | ${formatRangeBytes(image)} | ${
            Number.isFinite(fonts.median) ? numberText(fonts.median) : VERDICTS.NO_COUNTERPART
          } | ${lcpElement ?? VERDICTS.NO_COUNTERPART} | ${visitsCell(
            entry.samples,
          )} | ${requestErrors} |`,
        );
      }
    }
  }
  lines.push("");

  lines.push("## Requests loaded during scrolling");
  lines.push("");
  lines.push("| Profile | Page | Site | Scroll-loaded requests |");
  lines.push("| --- | --- | --- | --- |");
  for (const { id: profileId } of profiles) {
    for (const page of pages) {
      for (const [label, resultSet] of [
        ["baseline", baseline],
        ["candidate", candidate],
      ]) {
        const samples = samplesFor(resultSet, profileId, page);
        lines.push(
          `| ${profileId} | \`${page}\` | ${label} | ${scrollLoadedCell(samples)} |`,
        );
      }
    }
  }
  lines.push("");

  lines.push("## Visit completion");
  lines.push("");
  const incomplete = [];
  for (const [label, resultSet] of [
    ["baseline", baseline],
    ["candidate", candidate],
  ]) {
    for (const sample of Array.isArray(resultSet?.samples) ? resultSet.samples : []) {
      if (sample && sample.ok === false) {
        incomplete.push(
          `${label} ${sample.profile} \`${sample.page}\` visit ${sample.visit}: visit did not complete`,
        );
      }
    }
  }
  if (incomplete.length === 0) {
    lines.push("All recorded visits completed.");
  } else {
    for (const item of incomplete) lines.push(`- ${item}`);
  }
  lines.push("");
  lines.push("The wording \"look into this\" marks a metric for hand review. It is not a pass or a verdict on the site.");
  lines.push("");
  lines.push("Every request URL with its size is in the raw samples JSON next to this report.");
  lines.push("");
  return lines.join("\n");
}

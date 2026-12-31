// Pure helpers for the /demo page. The page, the importer
// (scripts/import-demo-capture.mjs) and the node tests use the same code.

export const DEMO_DIR = "public/evidence/demo";
export const MAX_LINES = 40;

/** The release tag from the output of `ledgerful --version`. */
export function engineTagFrom(versionText) {
  const found = /^ledgerful (\d+\.\d+\.\d+)\b/m.exec(versionText);
  if (!found) throw new Error("the version capture does not name a release");
  return `v${found[1]}`;
}

/** The day of the run: the date of the first record in the chain it verified. */
export function runDateFrom(chainText) {
  const found = /from genesis (\d{4}-\d{2}-\d{2})T/.exec(chainText);
  if (!found) throw new Error("the chain capture does not name a date");
  return found[1];
}

/** Whole lines of a capture, without the empty string after the last newline. */
export function captureLines(text) {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/**
 * Cut a capture at whole lines. A segment starts at the first line that begins
 * with `from` and ends before the next line that begins with `until`, or at the
 * end. Without segments the first `MAX_LINES` lines are kept.
 *
 * @param {string} text
 * @param {{ from?: string, until?: string }[]} [segments]
 * @returns {({ lines: string[] } | { omitted: number })[]}
 */
export function excerpt(text, segments) {
  const lines = captureLines(text);
  const ranges = [];
  if (segments) {
    let cursor = 0;
    for (const { from, until } of segments) {
      const start =
        from === undefined ? cursor : lines.findIndex((line, i) => i >= cursor && line.startsWith(from));
      if (start < 0) throw new Error(`no line starts with "${from}"`);
      let end = lines.length;
      if (until !== undefined) {
        end = lines.findIndex((line, i) => i > start && line.startsWith(until));
        if (end < 0) throw new Error(`no line starts with "${until}"`);
      }
      ranges.push([start, end]);
      cursor = end;
    }
  } else {
    ranges.push([0, Math.min(lines.length, MAX_LINES)]);
  }

  const parts = [];
  let done = 0;
  for (const [start, end] of ranges) {
    if (start > done) parts.push({ omitted: start - done });
    parts.push({ lines: lines.slice(start, end) });
    done = end;
  }
  if (lines.length > done) parts.push({ omitted: lines.length - done });
  return parts;
}

/**
 * The `agentSummary` field of the change_context answer in the MCP capture,
 * indented again so a person can read it.
 */
export function mcpAgentSummary(text) {
  for (const line of captureLines(text)) {
    const answer = JSON.parse(line)?.result?.content?.[0]?.text;
    if (!answer?.includes('"agentSummary"')) continue;
    // The answer begins with a one-line notice, then the JSON document.
    const data = JSON.parse(answer.slice(answer.indexOf("{")));
    return JSON.stringify(data.agentSummary, null, 2);
  }
  throw new Error("the MCP capture has no agentSummary answer");
}

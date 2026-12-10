// Extract the bodies of `node --input-type=module -e '…'` blocks from a workflow
// file so they can be checked without a shell.
//
// Why: the blocks are single-quoted shell words. One apostrophe inside the
// JavaScript (a comment is enough) ends the quote early, the rest of the script
// becomes extra arguments, and `process.argv[1]` is no longer the value the
// script expects. That is exactly how deploy run 48528823927 failed closed with
// "archive sha256 differs from deploy-record.json" without anything being wrong
// with the artifact.

const MARKER = "node --input-type=module -e '";

/**
 * @param {string} text
 * @returns {Array<{startLine: number, body: string}>}
 */
export function inlineScriptBodies(text) {
  const lines = text.split(/\r?\n/);
  const bodies = [];
  for (let index = 0; index < lines.length; index += 1) {
    const markerAt = lines[index].indexOf(MARKER);
    if (markerAt === -1) continue;
    const rest = lines[index].slice(markerAt + MARKER.length);
    if (rest.trimEnd().endsWith("'")) {
      // Same-line form: `-e 'script'`.
      const body = rest.trimEnd().slice(0, -1);
      bodies.push({ startLine: index + 1, body });
      continue;
    }
    let body = rest;
    let end = index + 1;
    for (; end < lines.length; end += 1) {
      if (/^\s*'/.test(lines[end])) break;
      body += `\n${lines[end]}`;
    }
    bodies.push({ startLine: index + 1, body });
    index = end;
  }
  return bodies;
}

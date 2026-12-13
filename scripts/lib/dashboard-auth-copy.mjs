import { parse } from "parse5";

const hiddenTags = new Set(["script", "style", "template"]);
const copyAttributes = new Set(["alt", "aria-label", "href", "title"]);

function readCopy(node) {
  if (hiddenTags.has(node.tagName)) return "";
  if (node.nodeName === "#text") return node.value;
  const attributes = (node.attrs ?? [])
    .filter(({ name }) => copyAttributes.has(name))
    .map(({ value }) => value);
  return [...attributes, ...(node.childNodes ?? []).map(readCopy)].join(" ");
}

export function dashboardAuthCopyFailures(html, { explainHandoff = false } = {}) {
  const copy = readCopy(parse(html)).replace(/\s+/g, " ").toLowerCase();
  const failures = [];

  if (/[?&]token\s*=|\btokeni[sz]ed url\b/.test(copy)) {
    failures.push("describes a dashboard URL containing the session token");
  }
  if (/\bnever\s+(?:persist\w*|writ\w*|stor\w*|sav\w*)\b[^.!?]{0,45}\bdisk\b/.test(copy)) {
    failures.push("makes an unqualified claim that the session token is never written to disk");
  }

  if (explainHandoff) {
    const required = [
      [/\bauthorization\b/, "the Authorization header"],
      [/\bbearer\b/, "the bearer token"],
      [/\b(?:in|browser|dashboard) memory\b/, "browser memory"],
      [/\bfragment\b/, "the URL fragment"],
      [/\b(?:strip\w*|clear\w*|remov\w*)\b/, "removal of the URL fragment"],
    ];
    for (const [pattern, detail] of required) {
      if (!pattern.test(copy)) failures.push(`omits ${detail}`);
    }
  }
  return failures;
}

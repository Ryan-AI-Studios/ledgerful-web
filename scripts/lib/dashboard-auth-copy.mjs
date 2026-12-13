import { parse } from "parse5";

const hiddenTags = new Set(["script", "style", "template"]);
const copyAttributes = new Set(["alt", "aria-label", "href", "title"]);
const blockTags = new Set([
  "dd", "div", "dt", "figcaption", "h1", "h2", "h3", "h4", "li", "p", "pre", "td", "th",
]);

function readCopy(node, includeAttributes) {
  if (hiddenTags.has(node.tagName)) return "";
  if (node.nodeName === "#text") return node.value.replace(/\s+/g, " ");
  const attributes = includeAttributes
    ? (node.attrs ?? [])
      .filter(({ name }) => copyAttributes.has(name))
      .map(({ value }) => value.replace(/\s+/g, " "))
    : [];
  const children = (node.childNodes ?? []).map((child) => readCopy(child, includeAttributes));
  const copy = [...attributes, ...children].join(" ");
  return blockTags.has(node.tagName) ? `\n${copy}\n` : copy;
}

function copyBlocks(root, includeAttributes) {
  return readCopy(root, includeAttributes).toLowerCase().split("\n")
    .map((block) => block.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const fragmentAction = "(?:clear(?:s|ed|ing)?|strip(?:s|ped|ping)?|remov(?:e|es|ed|ing))";
const fragment = "(?:(?:one-use|one-time|url) )*fragment";

export function dashboardAuthCopyFailures(html, { explainHandoff = false } = {}) {
  const root = parse(html);
  const copy = copyBlocks(root, true);
  const failures = [];

  if (copy.some((block) => /[?&]token\s*=|\btokeni[sz]ed url\b/.test(block))) {
    failures.push("describes a dashboard URL containing the session token");
  }
  const sentences = copy.flatMap((block) => block.split(/[.!?]\s+/));
  if (sentences.some((sentence) =>
    /\b(?:token|bearer)\b/.test(sentence) &&
    /\b(?:never|not)\s+(?:persist\w*|writ\w*|stor\w*|sav\w*)\b[^.!?]{0,60}\b(?:disk|(?:local )?files?)\b/.test(sentence) &&
    !/\bbrowser\s+(?:(?:does|do|is)\s+not\b|never\b)/.test(sentence)
  )) {
    failures.push("makes an unqualified claim that the session token is never written to disk");
  }
  if (sentences.some((sentence) =>
    (/\b(?:loopback[- ]only|no external bind|binds? exclusively|(?:binds?|listens?) only (?:on|to) loopback)\b/.test(sentence) ||
      /\b(?:dashboard|daemon)\b[^.!?]{0,65}\b(?:binds? to|uses) loopback\b/.test(sentence)) &&
    !/\b(?:by default|default (?:address|bind))\b/.test(sentence)
  )) {
    failures.push("describes the loopback bind address as an unconditional restriction");
  }

  if (explainHandoff) {
    const prose = copyBlocks(root, false);
    const required = [
      [/\b(?:sends|attaches) (?:it|the bearer(?: token)?)(?: to api requests)? in the authorization header\b/, "the Authorization header"],
      [/\bbrowser (?:keeps|holds|stores) the bearer(?: token)? in (?:browser )?memory\b/, "the bearer token held in browser memory"],
      [new RegExp(`\\b(?:(?:browser|dashboard) ${fragmentAction} (?:the )?${fragment}|${fragment} (?:that|which) (?:the )?(?:browser|dashboard) ${fragmentAction})\\b`), "removal of the URL fragment"],
      [/\bdaemon (?:writes|records) (?:a (?:session )?token file|(?:the |a )?(?:session )?token to (?:a |the )?(?:local )?file) by default\b/, "the daemon's default token file"],
    ];
    for (const [pattern, detail] of required) {
      if (!prose.some((block) => pattern.test(block))) failures.push(`omits ${detail}`);
    }
  }
  return failures;
}

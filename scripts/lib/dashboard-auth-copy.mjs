import { parse } from "parse5";

const hiddenTags = new Set(["script", "style", "template"]);
const copyAttributes = new Set(["alt", "aria-label", "href", "title"]);
const blockTags = new Set([
  "dd", "div", "dt", "figcaption", "h1", "h2", "h3", "h4", "li", "p", "pre", "td", "th", "text", "tspan", "desc", "title",
]);

function readCopy(node, includeAttributes) {
  if (hiddenTags.has(node.tagName)) return "";
  if (!includeAttributes && (node.tagName === "head" || node.namespaceURI === "http://www.w3.org/2000/svg" ||
      (node.attrs ?? []).some(({ name, value }) => name === "hidden" || (name === "aria-hidden" && value === "true")))) return "";
  if (node.nodeName === "#text") return node.value.replace(/\s+/g, " ");
  const children = (node.childNodes ?? []).map((child) => readCopy(child, includeAttributes));
  const copy = children.join("");
  return blockTags.has(node.tagName) ? `\n${copy}\n` : copy;
}

function copyBlocks(root, includeAttributes) {
  return readCopy(root, includeAttributes).toLowerCase().split("\n")
    .map((block) => block.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const fragmentAction = "(?:clear(?:s|ed|ing)?|strip(?:s|ped|ping)?|remov(?:e|es|ed|ing))";
const fragment = "(?:(?:one-use|one-time|url) )*fragment";
const bindClaim = /\b(?:dashboard|daemon|server)\b[^!?;]{0,100}?\b(?:binds?(?: by default)?(?: to)?|bind address is|defaults to|uses|listens? (?:on|at)|serves? (?:on|at)|(?:is )?bound to|is served by the cli on) (?:loopback|(?:https?:\/\/)?127\.0\.0\.1)(?::\d+)?\b/g;

function bindIsDefault(sentence, match) {
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  return /\bby default,?\s*(?:the\s+)?(?:local\s+)?$/.test(before) ||
    /\b(?:binds? by default|defaults to)\b/.test(match[0]) || /^\s+by default\b/.test(after);
}

function hasStorageOverclaim(block) {
  const clauses = block.split(/[.!?]\s+|;\s*|(?:,?\s+)(?=(?:and|while|nor|but)\s+(?:does\s+)?(?:the )?(?:browser|daemon|dashboard|server|it)\b)/);
  return clauses.some((clause, index) => {
    const negative = /\b(?:never|not)\s+(?:persist\w*|writ\w*|stor\w*|sav\w*)\b[^.!?;]{0,60}\b(?:disk|(?:local )?files?)\b/.test(clause) ||
      /\bnor\s+does\s+(?:the\s+)?daemon\s+(?:persist\w*|writ\w*|stor\w*|sav\w*)\b[^.!?;]{0,60}\b(?:disk|(?:local )?files?)\b/.test(clause);
    const token = /\b(?:tokens?|bearer)\b/.test(clause) ||
      (index > 0 && /\bit\b/.test(clause) && /\b(?:tokens?|bearer)\b/.test(clauses[index - 1]));
    const browserOnly = /\bbrowser\s+(?:(?:does|do|is)\s+not\b|never\b)/.test(clause) && !/\bdaemon\b/.test(clause);
    return negative && token && !browserOnly;
  });
}

export function dashboardAuthCopyFailures(html, { explainHandoff = false } = {}) {
  const root = parse(html);
  const separate = [];
  function collectSeparate(node) {
    if (hiddenTags.has(node.tagName)) return;
    if (node.tagName === "span" || node.tagName === "strong") separate.push(...copyBlocks(node, true));
    for (const { name, value } of node.attrs ?? []) {
      if (copyAttributes.has(name) || (node.tagName === "meta" && name === "content")) separate.push(value.toLowerCase().replace(/\s+/g, " ").trim());
    }
    for (const child of node.childNodes ?? []) collectSeparate(child);
  }
  collectSeparate(root);
  const copy = [...copyBlocks(root, true), ...separate];
  const failures = [];

  if (copy.some((block) => /[?&]token\s*=|\btokeni[sz]ed url\b/.test(block))) {
    failures.push("describes a dashboard URL containing the session token");
  }
  const sentences = copy.flatMap((block) => block.split(/[.!?]\s+|;\s*|(?:,?\s+(?:and|while|nor|but)\s+)(?=(?:the )?(?:browser|daemon|dashboard|server|it)\b)/));
  if (copy.some(hasStorageOverclaim)) {
    failures.push("makes an unqualified claim that the session token is never written to disk");
  }
  if (sentences.some((sentence) => {
    const matches = [...sentence.matchAll(bindClaim)];
    return /\b(?:loopback[- ]only|no external bind|binds? exclusively|bind address is (?:https?:\/\/)?127\.0\.0\.1(?::\d+)? only|(?:binds?|listens?) only (?:on|to) (?:loopback|(?:https?:\/\/)?127\.0\.0\.1))\b/.test(sentence) ||
      /\b(?:dashboard|daemon|server)\b[^!?;]{0,100}\b(?:has no network access|is not (?:accessible|reachable) from (?:the internet|(?:any )?other machines?|your network))\b/.test(sentence) ||
      matches.some((match) => !bindIsDefault(sentence, match));
  }) || copy.some((block) => {
    const parts = block.split(/[.!?]\s+|;\s*/);
    return parts.some((sentence, index) => index > 0 &&
      [...parts[index - 1].matchAll(bindClaim)].length > 0 &&
      /^it is not (?:accessible|reachable) from (?:the internet|(?:any )?other machines?|your network)\b/.test(sentence.trim()));
  })) {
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

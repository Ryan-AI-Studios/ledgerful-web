import { parse } from "parse5";

const hiddenTags = new Set(["script", "style", "template"]);
const copyAttributes = new Set(["alt", "aria-label", "aria-description", "href", "title"]);
const blockTags = new Set([
  "dd", "div", "dt", "figcaption", "h1", "h2", "h3", "h4", "li", "p", "pre", "td", "th", "text", "tspan", "desc", "title",
]);

function readCopy(node, includeAttributes, spacedSiblings = false) {
  if (hiddenTags.has(node.tagName)) return "";
  if (node.tagName === "br") return "\n";
  if (!includeAttributes && (node.tagName === "head" || node.namespaceURI === "http://www.w3.org/2000/svg" ||
      (node.attrs ?? []).some(({ name, value }) => name === "hidden" || (name === "aria-hidden" && value === "true")))) return "";
  if (node.nodeName === "#text") return node.value.replace(/\s+/g, " ");
  const children = node.childNodes ?? [];
  const copy = children.reduce((text, child, index) => {
    const value = readCopy(child, includeAttributes, spacedSiblings);
    const siblingBoundary = spacedSiblings && index > 0 && children[index - 1].tagName && child.tagName && /[\p{L}\p{N}]$/u.test(text) && /^[\p{L}\p{N}]/u.test(value);
    return text + ((siblingBoundary || (/[.!?]$/.test(text) && /^[A-Za-z]/.test(value))) ? " " : "") + value;
  }, "");
  return blockTags.has(node.tagName) ? `\n${copy}\n` : copy;
}

function copyBlocks(root, includeAttributes, spacedSiblings = false) {
  return readCopy(root, includeAttributes, spacedSiblings).toLowerCase().split("\n")
    .map((block) => block.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const fragmentAction = "(?:clear(?:s|ed|ing)?|strip(?:s|ped|ping)?|remov(?:e|es|ed|ing))";
const fragment = "(?:(?:one-use|one-time|url) )*fragment";
const bindClaim = /\b(?:dashboard|daemon|server)\b[^.!?;]{0,100}?\b(?<verb>binds?(?: by default)?(?: only)?(?: to)?|(?:default )?bind address is|defaults to|uses|listens? (?:only )?(?:on|at)|serves? (?:only )?(?:on|at)|(?:is )?bound (?:only )?to|is served by the cli on) (?<address>loopback|localhost|(?:https?:\/\/)?127\.0\.0\.1)(?![a-z0-9-]|\.[a-z0-9])(?::\d+)?\/?(?: only)?/g;

function bindIsDefault(sentence, match) {
  const before = sentence.slice(0, match.index);
  const after = sentence.slice(match.index + match[0].length);
  if (/\bonly\b/.test(match[0])) return false;
  return /^\s*by default,?\s*(?:the\s+)?(?:(?:local|ledgerful)\s+)?$/.test(before) ||
    /\b(?:binds? by default|defaults to|default bind address is)\b/.test(match.groups.verb) || /^\s+by default\b/.test(after);
}

function hasBindOverclaim(sentence) {
  return /\b(?:loopback[- ]only|no external bind|binds? exclusively|bind address is (?:https?:\/\/)?127\.0\.0\.1(?::\d+)? only|(?:binds?|listens?) only (?:on|to) (?:loopback|(?:https?:\/\/)?127\.0\.0\.1))\b/.test(sentence) ||
    /\b(?:dashboard|daemon|server)\b[^.!?;]{0,100}\b(?:has no network access|is not (?:accessible|reachable) from (?:the internet|(?:any )?other machines?|your network))\b/.test(sentence) ||
    [...sentence.matchAll(bindClaim)].some((match) => !bindIsDefault(sentence, match));
}

const subject = "(?:the )?(?:ledgerful |session |dashboard )?(?:browser|daemon|dashboard|server|cli|it|tokens?|bearer)";
const clauseSplit = new RegExp(`[.!?]\\s+|;\\s*|,?\\s+(?=(?:and|while|whereas|nor|but)\\s+(?:(?:does|is)\\s+)?${subject}\\b)`);

function hasStorageOverclaim(block) {
  const clauses = block.replace(/’/g, "'").split(clauseSplit);
  return clauses.some((clause, index) => {
    const negative = /\b(?:never|not|doesn't|isn't|aren't)\s+(?:persist\w*|writ\w*|stor\w*|sav\w*)\b[^.!?;]{0,60}\b(?:disk|(?:local )?files?)\b/.test(clause) ||
      /\bnor\s+(?:does\s+(?:the\s+)?(?:daemon|server|dashboard|cli)|is\s+(?:it|the\s+token))\s+(?:persist\w*|writ\w*|stor\w*|sav\w*)\b[^.!?;]{0,60}\b(?:disk|(?:local )?files?)\b/.test(clause);
    const token = /\b(?:tokens?|bearer)\b/.test(clause) ||
      (/\b(?:it|them|they)\b/.test(clause) && clauses.slice(Math.max(0, index - 2), index).some((prior) => /\b(?:tokens?|bearer)\b/.test(prior)));
    const browserOnly = /\bbrowser\s+(?:(?:does|do|is)\s+not\b|never\b|(?:doesn't|isn't|aren't)\b)/.test(clause) && !/\b(?:daemon|server|cli)\s+(?:never|doesn't|does not)\b/.test(clause);
    return negative && token && !browserOnly;
  });
}

export function dashboardAuthCopyFailures(html, { explainHandoff = false } = {}) {
  const root = parse(html);
  const separate = [];
  function collectSeparate(node) {
    if (hiddenTags.has(node.tagName)) return;
    for (const { name, value } of node.attrs ?? []) {
      if (copyAttributes.has(name) || (node.tagName === "meta" && name === "content")) separate.push(value.toLowerCase().replace(/\s+/g, " ").trim());
    }
    for (const child of node.childNodes ?? []) collectSeparate(child);
  }
  collectSeparate(root);
  const copy = [...copyBlocks(root, true), ...copyBlocks(root, true, true), ...separate];
  const failures = [];

  if (copy.some((block) => /[?&]token\s*=|\btokeni[sz]ed url\b/.test(block))) {
    failures.push("describes a dashboard URL containing the session token");
  }
  const sentences = copy.flatMap((block) => block.split(clauseSplit));
  if (copy.some(hasStorageOverclaim)) {
    failures.push("makes an unqualified claim that the session token is never written to disk");
  }
  if (sentences.some(hasBindOverclaim) || copy.some((block) => {
    const parts = block.split(clauseSplit);
    return parts.some((sentence, index) => {
      if (index === 0) return false;
      const previous = parts[index - 1];
      const actor = /\b(dashboard|daemon|server)\b/.exec(previous);
      const pronoun = /^(?:(?:and|while|but)\s+)?it\s+/;
      if (!actor || !pronoun.test(sentence.trim()) ||
          (![...previous.matchAll(bindClaim)].length && !/^(?:and|while|but)\s+it\b/.test(sentence.trim()))) return false;
      return hasBindOverclaim(sentence.trim().replace(pronoun, `${actor[1]} `));
    });
  })) {
    failures.push("describes the loopback bind address as an unconditional restriction");
  }

  if (explainHandoff) {
    const prose = copyBlocks(root, false);
    const required = [
      [/\b(?:sends|attaches) (?:it|the bearer(?: token)?)(?: to api requests)? in the authorization header\b/, "the Authorization header"],
      [/\bbrowser (?:keeps|holds|stores) the bearer(?: token)? in (?:browser )?memory\b/, "the bearer token held in browser memory"],
      [new RegExp(`\\b(?:(?:browser|dashboard) ${fragmentAction} (?:the )?${fragment}|${fragment} (?:that|which) (?:the )?(?:browser|dashboard) ${fragmentAction})\\b`), "removal of the URL fragment"],
      [/\b(?:daemon|dashboard server) (?:writes|records) (?:a (?:session )?token file|(?:the |a )?(?:session )?token to (?:a |the )?(?:local )?file) by default\b/, "the daemon's default token file"],
    ];
    for (const [pattern, detail] of required) {
      if (!prose.some((block) => pattern.test(block))) failures.push(`omits ${detail}`);
    }
  }
  return failures;
}

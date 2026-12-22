import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const cssSource = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const themeAttribute = /\[data-theme=(?:"(light|dark)"|'(light|dark)')\]/g;

function normalizeWhitespace(value) {
  return value.replace(/\s+/g, " ").trim();
}

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, " ");
}

function splitSelectorList(prelude) {
  const selectors = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < prelude.length; index += 1) {
    const char = prelude[index];
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (char === "," && depth === 0) {
      selectors.push(normalizeWhitespace(prelude.slice(start, index)));
      start = index + 1;
    }
  }
  selectors.push(normalizeWhitespace(prelude.slice(start)));
  return selectors.filter(Boolean);
}

function combineSelectors(parents, children) {
  const combined = [];
  for (const parent of parents) {
    for (const child of children) {
      combined.push(normalizeWhitespace(child.includes("&") ? child.replaceAll("&", parent) : `${parent} ${child}`));
    }
  }
  return combined;
}

function parseRules(source) {
  const text = stripComments(source);
  const rules = [];
  let pos = 0;

  function parseDeclaration(raw) {
    const colon = raw.indexOf(":");
    if (colon === -1) throw new Error(`Unparseable declaration: ${raw}`);
    return [normalizeWhitespace(raw.slice(0, colon)), normalizeWhitespace(raw.slice(colon + 1))];
  }

  function readPrelude(stops) {
    const start = pos;
    let depth = 0;
    while (pos < text.length) {
      const char = text[pos];
      if (char === "(" || char === "[") depth += 1;
      else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
      else if (depth === 0 && stops.includes(char)) break;
      pos += 1;
    }
    return normalizeWhitespace(text.slice(start, pos));
  }

  function parseBlock(atRules, selectors) {
    const declarations = [];
    const flush = () => {
      if (selectors && declarations.length > 0) {
        rules.push({ atRules: [...atRules], selectors: [...selectors], declarations: declarations.splice(0) });
      } else {
        declarations.length = 0;
      }
    };

    while (pos < text.length) {
      while (pos < text.length && /\s/.test(text[pos])) pos += 1;
      if (pos >= text.length) break;
      if (text[pos] === "}") {
        pos += 1;
        break;
      }
      if (text[pos] === ";") {
        pos += 1;
        continue;
      }

      if (text[pos] === "@") {
        const prelude = readPrelude(["{", ";", "}"]);
        if (text[pos] === ";") {
          pos += 1;
          continue;
        }
        if (text[pos] === "{") {
          pos += 1;
          flush();
          parseBlock([...atRules, prelude], selectors);
          continue;
        }
      }

      const prelude = readPrelude([";", "{", "}"]);
      if (prelude.length === 0) {
        pos += 1;
        continue;
      }
      const next = text[pos];
      if (next === ";") {
        pos += 1;
        declarations.push(parseDeclaration(prelude));
        continue;
      }
      if (next === "{") {
        pos += 1;
        flush();
        const childSelectors = selectors
          ? combineSelectors(selectors, splitSelectorList(prelude))
          : splitSelectorList(prelude);
        parseBlock(atRules, childSelectors);
        continue;
      }
      if (next === "}" || pos >= text.length) {
        declarations.push(parseDeclaration(prelude));
        if (next === "}") pos += 1;
        break;
      }
    }
    flush();
  }

  parseBlock([], null);
  return rules;
}

function themesInSelector(selector) {
  return [...selector.matchAll(themeAttribute)].map((match) => match[1] ?? match[2]);
}

function toSystemSelector(selector) {
  return selector
    .replace(/^html\[data-theme=(?:"(?:light|dark)"|'(?:light|dark)')\]/, "html:not([data-theme])")
    .replace(/\[data-theme=(?:"(?:light|dark)"|'(?:light|dark)')\]/g, ":root:not([data-theme])");
}

function declarationKey([property, value]) {
  return `${property}: ${value}`;
}

function sortedDeclarations(declarations) {
  return declarations.map(declarationKey).sort();
}

function sameSelectorSet(left, right) {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((selector, index) => selector === b[index]);
}

function sameDeclarations(left, right) {
  const a = sortedDeclarations(left);
  const b = sortedDeclarations(right);
  return a.length === b.length && a.every((declaration, index) => declaration === b[index]);
}

function isPrintRule(rule) {
  return rule.atRules.some((atRule) => atRule === "@media print" || atRule.startsWith("@media print"));
}

/** The conditions around a rule, without the system theme one. */
function otherConditions(rule, systemAtRule) {
  return rule.atRules.filter((atRule) => atRule !== systemAtRule);
}

/** Order decides which of two rules wins, so twins have to come in the same order.
 *  Walks `rules` and looks for each twin after the previous one. */
function inSameOrder(rules, candidates, isTwin) {
  let next = 0;
  for (const rule of rules) {
    const offset = candidates.slice(next).findIndex((candidate) => isTwin(rule, candidate));
    if (offset === -1) return false;
    next += offset + 1;
  }
  return true;
}

export function analyzeThemeRules(source) {
  const rules = parseRules(source);
  const errors = [];
  const systemLightAtRule = "@media (prefers-color-scheme: light)";
  const systemDarkAtRule = "@media (prefers-color-scheme: dark)";
  let explicitThemeRuleCount = 0;
  let printThemeRuleCount = 0;

  function isSystemTwin(explicit, system, theme) {
    const systemAtRule = theme === "light" ? systemLightAtRule : systemDarkAtRule;
    return (
      system.atRules.includes(systemAtRule) &&
      sameSelectorSet(explicit.selectors.map(toSystemSelector), system.selectors) &&
      sameDeclarations(explicit.declarations, system.declarations) &&
      JSON.stringify(otherConditions(system, systemAtRule)) === JSON.stringify(explicit.atRules)
    );
  }

  for (const rule of rules) {
    if (isPrintRule(rule)) {
      const overridesRootOrTheme = rule.selectors.some(
        (selector) =>
          selector === ":root" ||
          selector.startsWith(":root ") ||
          themesInSelector(selector).length > 0,
      );
      if (!overridesRootOrTheme) continue;
      printThemeRuleCount += 1;
      if (!rule.selectors.includes(":root:not([data-theme])")) {
        errors.push(
          `Print override for :root or an explicit theme does not cover :root:not([data-theme]): ${rule.selectors.join(", ")}`,
        );
      }
      continue;
    }

    const selectorThemes = rule.selectors.map((selector) => themesInSelector(selector));
    const themed = selectorThemes.filter((themes) => themes.length > 0);
    if (themed.length === 0) continue;
    explicitThemeRuleCount += 1;

    if (selectorThemes.some((themes) => themes.length !== 1)) {
      errors.push(`Rule mixes themed and unthemed selectors: ${rule.selectors.join(", ")}`);
      continue;
    }
    const themeSet = new Set(selectorThemes.flat());
    if (themeSet.size !== 1) {
      errors.push(`Rule mixes light and dark selectors: ${rule.selectors.join(", ")}`);
      continue;
    }
    const [theme] = themeSet;
    const expectedAtRule = theme === "light" ? systemLightAtRule : systemDarkAtRule;
    const mirror = rules.find((candidate) => !isPrintRule(candidate) && isSystemTwin(rule, candidate, theme));
    if (!mirror) {
      errors.push(
        `Missing or different system ${theme} mirror for ${rule.selectors.join(", ")} (expected ${expectedAtRule})`,
      );
    }
  }

  // The other direction: a rule for unthemed pages without an explicit twin would
  // give a visitor without script a page that nobody else sees.
  for (const rule of rules) {
    if (isPrintRule(rule) || !rule.selectors.some((selector) => selector.includes(":not([data-theme])"))) continue;
    const systemThemes = [
      ...(rule.atRules.includes(systemLightAtRule) ? ["light"] : []),
      ...(rule.atRules.includes(systemDarkAtRule) ? ["dark"] : []),
    ];
    const twin = rules.some(
      (candidate) =>
        !isPrintRule(candidate) &&
        systemThemes.length === 1 &&
        candidate.selectors.every((selector) => themesInSelector(selector).join() === systemThemes[0]) &&
        isSystemTwin(candidate, rule, systemThemes[0]),
    );
    if (!twin) errors.push(`System theme rule without an explicit twin: ${rule.selectors.join(", ")}`);
  }

  for (const theme of ["light", "dark"]) {
    const systemAtRule = theme === "light" ? systemLightAtRule : systemDarkAtRule;
    const explicit = rules.filter(
      (rule) =>
        !isPrintRule(rule) && rule.selectors.every((selector) => themesInSelector(selector).join() === theme),
    );
    const system = rules.filter(
      (rule) =>
        !isPrintRule(rule) &&
        rule.atRules.includes(systemAtRule) &&
        rule.selectors.some((selector) => selector.includes(":not([data-theme])")),
    );
    if (
      !inSameOrder(explicit, system, (a, b) => isSystemTwin(a, b, theme)) ||
      !inSameOrder(system, explicit, (a, b) => isSystemTwin(b, a, theme))
    ) {
      errors.push(`The ${theme} rules and their system twins are not in the same order`);
    }
  }

  if (explicitThemeRuleCount === 0) errors.push("No explicit theme rules were found");
  if (printThemeRuleCount === 0) errors.push("No print override for an explicit theme was found");
  return { rules, errors, explicitThemeRuleCount, printThemeRuleCount };
}

test("globals.css mirrors every explicit theme rule for the system preference", () => {
  const { errors } = analyzeThemeRules(cssSource);
  assert.deepEqual(errors, []);
});

test("the explicit light token block and the system light block declare the same tokens", () => {
  const { rules } = analyzeThemeRules(cssSource);
  const explicitLight = rules.find(
    (rule) =>
      !isPrintRule(rule) &&
      rule.atRules.length === 0 &&
      sameSelectorSet(rule.selectors, ['[data-theme="light"]']),
  );
  const systemLight = rules.find(
    (rule) =>
      !isPrintRule(rule) &&
      rule.atRules.includes("@media (prefers-color-scheme: light)") &&
      sameSelectorSet(rule.selectors, [":root:not([data-theme])"]),
  );
  assert.ok(explicitLight, "the explicit light token block exists");
  assert.ok(systemLight, "the system light token block exists");
  assert.ok(explicitLight.declarations.length > 10);
  assert.deepEqual(sortedDeclarations(systemLight.declarations), sortedDeclarations(explicitLight.declarations));
});

test("the theme mirror check fails when a system token drifts or print misses unthemed pages", () => {
  const drifted = `
    [data-theme="light"] { --canvas: white; }
    @media (prefers-color-scheme: light) { :root:not([data-theme]) { --canvas: black; } }
  `;
  assert.ok(analyzeThemeRules(drifted).errors.some((error) => error.includes("prefers-color-scheme: light")));

  const laterOverride = `
    [data-theme="light"] { --canvas: white; }
    @media (prefers-color-scheme: light) { :root:not([data-theme]) { --canvas: white; } }
    @media (prefers-color-scheme: light) { :root:not([data-theme]) { --canvas: black; } }
  `;
  assert.ok(analyzeThemeRules(laterOverride).errors.some((error) => error.includes("without an explicit twin")));

  const narrowed = `
    [data-theme="light"] { --canvas: white; }
    @media (max-width: 480px), (min-width: 901px) {
      @media (prefers-color-scheme: light) { :root:not([data-theme]) { --canvas: white; } }
    }
  `;
  assert.ok(analyzeThemeRules(narrowed).errors.some((error) => error.includes("system light mirror")));

  for (const [explicit, system] of [
    [["white", "black"], ["black", "white"]],
    [["white", "black"], ["white", "black", "white"]],
    [["white", "black", "white"], ["white", "black"]],
  ]) {
    const reordered = `
      ${explicit.map((value) => `[data-theme="light"] { --canvas: ${value}; }`).join("\n")}
      @media (prefers-color-scheme: light) {
        ${system.map((value) => `:root:not([data-theme]) { --canvas: ${value}; }`).join("\n")}
      }
    `;
    assert.ok(analyzeThemeRules(reordered).errors.some((error) => error.includes("not in the same order")));
  }

  const uncoveredPrint = `
    [data-theme="light"] { --canvas: white; }
    @media (prefers-color-scheme: light) { :root:not([data-theme]) { --canvas: white; } }
    @media print { :root, [data-theme="light"] { --canvas: white; } }
  `;
  assert.ok(analyzeThemeRules(uncoveredPrint).errors.some((error) => error.includes(":root:not([data-theme])")));

  const uncoveredRootPrint = `
    [data-theme="light"] { --canvas: white; }
    @media (prefers-color-scheme: light) { :root:not([data-theme]) { --canvas: white; } }
    @media print { :root { --canvas: white; } }
  `;
  assert.ok(analyzeThemeRules(uncoveredRootPrint).errors.some((error) => error.includes(":root:not([data-theme])")));

  const missingMirror = `
    [data-theme="light"] { --canvas: white; }
    @media (prefers-color-scheme: light) { :root:not([data-theme]) { --canvas: white; } }
    @media print { :root, :root:not([data-theme]), [data-theme="light"] { --canvas: white; } }
    [data-theme="dark"] { .status-available { color: green; } }
  `;
  assert.ok(analyzeThemeRules(missingMirror).errors.some((error) => error.includes("system dark mirror")));

  const mirrored = `
    [data-theme="dark"] { .status-available { color: green; } }
    @media (prefers-color-scheme: dark) { :root:not([data-theme]) { .status-available { color: green; } } }
    @media print { :root, :root:not([data-theme]), [data-theme="dark"] { --canvas: white; } }
  `;
  assert.deepEqual(analyzeThemeRules(mirrored).errors, []);
});

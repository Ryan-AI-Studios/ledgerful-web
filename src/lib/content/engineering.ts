import { indexableRoutes, type IndexableRoute } from "./routes";

export type EngineeringEvidenceReference = {
  label: string;
  url: string;
};

export type EngineeringCorrection = {
  date: string;
  text: string;
};

export type EngineeringApproval = {
  reviewer: string;
  date: string;
  commit: string;
};

export type EngineeringBodyBlock =
  | { type: "heading"; anchor: string; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered?: boolean; items: string[] }
  | { type: "code"; language?: string; caption?: string; code: string }
  | {
      type: "table";
      caption: string;
      columns: string[];
      rows: string[][];
    }
  | {
      type: "figure";
      src: string;
      alt: string;
      width: number;
      height: number;
      caption: string;
    };

export type EngineeringArticle = {
  slug: string;
  title: string;
  summary: string;
  author: string;
  published: string;
  revised?: string;
  disclosure: string;
  evidence: EngineeringEvidenceReference[];
  relatedGuides: IndexableRoute[];
  corrections: EngineeringCorrection[];
  approval: EngineeringApproval;
  body: EngineeringBodyBlock[];
};

/**
 * Approved engineering reports. Empty until a person supplies an approved
 * article; the test fixture under tests/fixtures/engineering/ is not shipped.
 */
export const engineeringArticles: EngineeringArticle[] = [];

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
/** Ids that the article view uses for its own sections. */
const RESERVED_ANCHORS = ["evidence", "related-guides", "corrections"];
/** Slugs become ids too, so they must not repeat an id of either view. */
const RESERVED_SLUGS = new Set([
  ...RESERVED_ANCHORS,
  "engineering-reports",
  "published-reports",
]);
const indexableGuideSet = new Set<string>(indexableRoutes);

function articleLabel(article: unknown, index: number): string {
  const slug = (article as { slug?: unknown } | null)?.slug;
  return typeof slug === "string" && slug.length > 0 ? slug : `#${index}`;
}

function fail(slug: string, field: string, message: string): never {
  throw new Error(`engineering article "${slug}": ${field} ${message}`);
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || !/^https:\/\//i.test(value)) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** A file on this site, such as /evidence/chart.png. */
function isSitePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\/[A-Za-z0-9._/-]+$/.test(value) &&
    !value.slice(1).split("/").some((part) => ["", ".", ".."].includes(part))
  );
}

export function validateEngineeringArticles(
  list: readonly EngineeringArticle[],
): void {
  if (!Array.isArray(list)) {
    throw new Error("engineering articles: list must be an array");
  }

  const seenSlugs = new Set<string>();
  const seenTitles = new Set<string>();

  for (const [index, article] of list.entries()) {
    const slug = articleLabel(article, index);
    if (!article || typeof article !== "object") {
      fail(slug, "slug", "article must be an object");
    }

    if (typeof article.slug !== "string" || !SLUG_RE.test(article.slug)) {
      fail(slug, "slug", "must be lowercase words joined by hyphens");
    }
    if (RESERVED_SLUGS.has(article.slug)) {
      fail(slug, "slug", "is used by the page itself");
    }
    if (seenSlugs.has(article.slug)) {
      fail(slug, "slug", "is repeated");
    }
    seenSlugs.add(article.slug);

    if (!isNonEmptyString(article.title)) {
      fail(slug, "title", "is missing");
    }
    if (seenTitles.has(article.title)) {
      fail(slug, "title", "is repeated");
    }
    seenTitles.add(article.title);

    if (!isNonEmptyString(article.summary)) {
      fail(slug, "summary", "is missing");
    }
    if (!isNonEmptyString(article.author)) {
      fail(slug, "author", "is missing");
    }
    if (!isNonEmptyString(article.disclosure)) {
      fail(slug, "disclosure", "is missing");
    }

    if (!isValidDate(article.published)) {
      fail(slug, "published", "must be a real calendar date (YYYY-MM-DD)");
    }

    if (article.revised !== undefined) {
      if (!isValidDate(article.revised)) {
        fail(slug, "revised", "must be a real calendar date (YYYY-MM-DD)");
      }
      if (article.revised < article.published) {
        fail(slug, "revised", "must not be before published");
      }
    }

    const corrections = Array.isArray(article.corrections)
      ? article.corrections
      : [];
    if (!Array.isArray(article.corrections)) {
      fail(slug, "corrections", "must be an array");
    }
    for (const [correctionIndex, correction] of corrections.entries()) {
      const field = `corrections[${correctionIndex}]`;
      if (!correction || typeof correction !== "object") {
        fail(slug, field, "must be an object");
      }
      if (!isValidDate(correction.date)) {
        fail(slug, `${field}.date`, "must be a real calendar date (YYYY-MM-DD)");
      }
      if (correction.date < article.published) {
        fail(slug, `${field}.date`, "must not be before published");
      }
      if (!isNonEmptyString(correction.text)) {
        fail(slug, `${field}.text`, "is missing");
      }
    }

    const approval = article.approval;
    if (!approval || typeof approval !== "object") {
      fail(slug, "approval", "is missing");
    }
    if (!isNonEmptyString(approval.reviewer)) {
      fail(slug, "approval.reviewer", "is missing");
    }
    if (!isValidDate(approval.date)) {
      fail(slug, "approval.date", "must be a real calendar date (YYYY-MM-DD)");
    }
    if (typeof approval.commit !== "string" || !COMMIT_RE.test(approval.commit)) {
      fail(slug, "approval.commit", "must be a 40-character lowercase commit");
    }

    if (!Array.isArray(article.evidence) || article.evidence.length === 0) {
      fail(slug, "evidence", "requires at least one reference");
    }
    const seenEvidence = new Set<string>();
    for (const [evidenceIndex, reference] of article.evidence.entries()) {
      const field = `evidence[${evidenceIndex}]`;
      if (!reference || typeof reference !== "object") {
        fail(slug, field, "must be an object");
      }
      if (!isNonEmptyString(reference.label)) {
        fail(slug, `${field}.label`, "is missing");
      }
      if (!isHttpsUrl(reference.url)) {
        fail(slug, `${field}.url`, "must be an https: URL");
      }
      if (seenEvidence.has(reference.url)) {
        fail(slug, `${field}.url`, "is repeated");
      }
      seenEvidence.add(reference.url);
    }

    if (!Array.isArray(article.relatedGuides)) {
      fail(slug, "relatedGuides", "must be an array");
    }
    const seenGuides = new Set<string>();
    for (const [guideIndex, guide] of article.relatedGuides.entries()) {
      if (typeof guide !== "string" || !indexableGuideSet.has(guide)) {
        fail(
          slug,
          `relatedGuides[${guideIndex}]`,
          `must be an indexable route: ${String(guide)}`,
        );
      }
      if (seenGuides.has(guide)) {
        fail(slug, `relatedGuides[${guideIndex}]`, "is repeated");
      }
      seenGuides.add(guide);
    }

    if (!Array.isArray(article.body) || article.body.length === 0) {
      fail(slug, "body", "must not be empty");
    }
    const seenAnchors = new Set<string>([...RESERVED_ANCHORS, article.slug]);
    for (const [blockIndex, block] of article.body.entries()) {
      const field = `body[${blockIndex}]`;
      if (!block || typeof block !== "object") {
        fail(slug, field, "must be an object");
      }
      switch (block.type) {
        case "heading": {
          if (!isNonEmptyString(block.anchor)) {
            fail(slug, `${field}.anchor`, "is missing");
          }
          if (!SLUG_RE.test(block.anchor)) {
            fail(slug, `${field}.anchor`, "must be lowercase words joined by hyphens");
          }
          if (seenAnchors.has(block.anchor)) {
            fail(slug, `${field}.anchor`, "is repeated or used by the page itself");
          }
          seenAnchors.add(block.anchor);
          if (!isNonEmptyString(block.text)) {
            fail(slug, `${field}.text`, "is missing");
          }
          break;
        }
        case "paragraph": {
          if (!isNonEmptyString(block.text)) {
            fail(slug, `${field}.text`, "is missing");
          }
          break;
        }
        case "list": {
          if (!Array.isArray(block.items)) {
            fail(slug, `${field}.items`, "must be an array");
          }
          if (block.items.length === 0 || !block.items.every(isNonEmptyString)) {
            fail(slug, `${field}.items`, "must hold text in every item");
          }
          break;
        }
        case "code": {
          if (!isNonEmptyString(block.code)) {
            fail(slug, `${field}.code`, "is missing");
          }
          if (block.caption !== undefined && !isNonEmptyString(block.caption)) {
            fail(slug, `${field}.caption`, "must hold text when it is given");
          }
          break;
        }
        case "table": {
          if (!isNonEmptyString(block.caption)) {
            fail(slug, `${field}.caption`, "is missing");
          }
          if (!Array.isArray(block.columns)) {
            fail(slug, `${field}.columns`, "must be an array");
          }
          if (!Array.isArray(block.rows)) {
            fail(slug, `${field}.rows`, "must be an array");
          }
          if (block.columns.length === 0 || !block.columns.every(isNonEmptyString)) {
            fail(slug, `${field}.columns`, "must name every column");
          }
          if (
            block.rows.length === 0 ||
            !block.rows.every(
              (row: unknown) =>
                Array.isArray(row) && row.length === block.columns.length,
            )
          ) {
            fail(slug, `${field}.rows`, "must have one cell for each column");
          }
          if (
            !block.rows.every((row: readonly unknown[]) =>
              row.every((cell) => typeof cell === "string"),
            )
          ) {
            fail(slug, `${field}.rows`, "must hold text in every cell");
          }
          break;
        }
        case "figure": {
          if (!isNonEmptyString(block.alt)) {
            fail(slug, `${field}.alt`, "figure alternative text is missing");
          }
          if (!isPositiveNumber(block.width)) {
            fail(slug, `${field}.width`, "must be a positive number");
          }
          if (!isPositiveNumber(block.height)) {
            fail(slug, `${field}.height`, "must be a positive number");
          }
          if (!isNonEmptyString(block.caption)) {
            fail(slug, `${field}.caption`, "is missing");
          }
          if (!isSitePath(block.src)) {
            fail(slug, `${field}.src`, "must be a path on this site");
          }
          break;
        }
        default: {
          fail(slug, `${field}.type`, "is not a known block type");
        }
      }
    }
  }
}

export function publishedEngineeringArticles(
  list: readonly EngineeringArticle[],
): EngineeringArticle[] {
  validateEngineeringArticles(list);
  return list.slice().sort((a, b) => {
    if (a.published !== b.published) {
      return a.published < b.published ? 1 : -1;
    }
    if (a.slug === b.slug) return 0;
    return a.slug < b.slug ? -1 : 1;
  });
}

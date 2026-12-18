import type { EngineeringArticle } from "./engineering";

export const engineeringFeedTitle = "Ledgerful engineering reports";
export const engineeringFeedDescription =
  "Reproducible engineering reports from Ledgerful.";

/** Characters that XML 1.0 does not allow, even as numeric references. */
const XML_FORBIDDEN =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu;

function escapeXml(value: string): string {
  return value
    .replace(XML_FORBIDDEN, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toRfc822Date(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toUTCString();
}

export function renderEngineeringFeed(
  articles: readonly EngineeringArticle[],
  { siteUrl }: { siteUrl: string },
): string {
  const base = siteUrl.replace(/\/+$/, "");
  const channelLink = `${base}/engineering`;
  const selfLink = `${channelLink}/feed.xml`;

  const items = articles
    .map((article) => {
      const link = `${channelLink}/${article.slug}`;
      return [
        "    <item>",
        `      <title>${escapeXml(article.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <description>${escapeXml(article.summary)}</description>`,
        `      <pubDate>${escapeXml(toRfc822Date(article.published))}</pubDate>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">`,
    "  <channel>",
    `    <title>${escapeXml(engineeringFeedTitle)}</title>`,
    `    <link>${escapeXml(channelLink)}</link>`,
    `    <description>${escapeXml(engineeringFeedDescription)}</description>`,
    `    <atom:link href="${escapeXml(selfLink)}" rel="self" type="application/rss+xml"/>`,
    ...(items ? [items] : []),
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

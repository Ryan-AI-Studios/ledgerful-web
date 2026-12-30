import Link from "next/link";
import { ScrollableTable } from "@/components/scrollable-table";
import type { EngineeringArticle, EngineeringBodyBlock } from "@/lib/content/engineering";
import { WindowBar } from "@/components/window-bar";

function EngineeringBodyBlockView({
  block,
  index,
}: {
  block: EngineeringBodyBlock;
  index: number;
}) {
  switch (block.type) {
    case "heading":
      return (
        <h2 key={index} id={block.anchor} className="doc-subhead">
          {block.text}{" "}
          <a
            href={`#${block.anchor}`}
            className="inline-link"
            aria-label={`Permalink to ${block.text}`}
          >
            #
          </a>
        </h2>
      );
    case "paragraph":
      return <p key={index}>{block.text}</p>;
    case "list":
      return block.ordered ? (
        <ol key={index} className="doc-step-list">
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{item}</li>
          ))}
        </ol>
      ) : (
        <ul key={index} className="web-doc-bullet-list">
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{item}</li>
          ))}
        </ul>
      );
    case "code": {
      const label =
        block.caption ??
        (block.language ? `Code example (${block.language})` : "Code example");
      return (
        <div key={index}>
          <div
            className="web-code-frame"
            role="region"
            aria-label={label}
            tabIndex={0}
          >
            <WindowBar />
            <pre className="web-code-surface">
              <code>{block.code}</code>
            </pre>
          </div>
          {block.caption ? <p className="doc-caption">{block.caption}</p> : null}
        </div>
      );
    }
    case "table":
      return (
        <div key={index}>
          <ScrollableTable label={`${block.caption}, horizontally scrollable`}>
            <table className="trust-table">
              <caption className="doc-caption">{block.caption}</caption>
              <thead>
                <tr>
                  {block.columns.map((column, columnIndex) => (
                    <th key={columnIndex} scope="col">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableTable>
        </div>
      );
    case "figure":
      return (
        <figure key={index} className="evidence-frame">
          <WindowBar />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="evidence-frame-media"
            src={block.src}
            alt={block.alt}
            width={block.width}
            height={block.height}
            loading="lazy"
            decoding="async"
          />
          <figcaption className="evidence-frame-meta">
            <span className="evidence-frame-caption">{block.caption}</span>
          </figcaption>
        </figure>
      );
  }
}

export function EngineeringIndexView({
  articles,
}: {
  articles: readonly EngineeringArticle[];
}) {
  return (
    <>
      <section className="page-hero compact">
        <p className="hero-kicker">Engineering reports</p>
        <h1 id="engineering-reports">Engineering reports</h1>
        <p>
          Reproducible engineering reports with evidence, related guides, and
          corrections.
        </p>
      </section>
      <section className="content-band" aria-labelledby="published-reports">
        <div className="section-heading">
          <h2 id="published-reports">Published reports</h2>
        </div>
        {articles.length === 0 ? (
          <p>No engineering reports are published.</p>
        ) : (
          <div className="timeline">
            {articles.map((article) => (
              <article key={article.slug}>
                <div>
                  <div className="timeline-meta">
                    <span>{article.published}</span>
                    <span>{article.author}</span>
                  </div>
                  <h3 id={article.slug} className="doc-subhead">
                    <Link href={`/engineering/${article.slug}`}>
                      {article.title}
                    </Link>
                  </h3>
                  <p>{article.summary}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export function EngineeringArticleView({
  article,
}: {
  article: EngineeringArticle;
}) {
  return (
    <article>
      <header className="page-hero compact">
        <p className="hero-kicker">Engineering report</p>
        <h1 id={article.slug}>{article.title}</h1>
        <div className="timeline-meta">
          <span>{article.author}</span>
          <span>
            <time dateTime={article.published}>{article.published}</time>
          </span>
          {article.revised ? (
            <span>
              Revised <time dateTime={article.revised}>{article.revised}</time>
            </span>
          ) : null}
        </div>
        <p>{article.summary}</p>
        <p className="doc-caption">
          Reviewed by {article.approval.reviewer} on{" "}
          <time dateTime={article.approval.date}>{article.approval.date}</time>{" "}
          at <code>{article.approval.commit}</code>.
        </p>
      </header>
      <section className="content-band" aria-label="Disclosure">
        <div className="disclosure-notice">
          <p>
            <strong>Disclosure:</strong> {article.disclosure}
          </p>
        </div>
      </section>
      <section className="content-band" aria-label="Article body">
        {article.body.map((block, index) => (
          <EngineeringBodyBlockView key={index} block={block} index={index} />
        ))}
      </section>
      <footer className="content-band">
        <section aria-labelledby="evidence">
          <h2 id="evidence" className="doc-subhead">
            Evidence
          </h2>
          <ul className="web-doc-bullet-list">
            {article.evidence.map((reference) => (
              <li key={reference.url}>
                <a
                  href={reference.url}
                  className="inline-link"
                  rel="noreferrer"
                >
                  {reference.label}
                </a>
              </li>
            ))}
          </ul>
        </section>
        {article.relatedGuides.length > 0 ? (
          <section aria-labelledby="related-guides">
            <h2 id="related-guides" className="doc-subhead">
              Related guides
            </h2>
            <ul className="web-doc-bullet-list">
              {article.relatedGuides.map((guide) => (
                <li key={guide}>
                  <Link href={guide} className="inline-link">
                    {guide}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {article.corrections.length > 0 ? (
          <section aria-labelledby="corrections">
            <h2 id="corrections" className="doc-subhead">
              Corrections
            </h2>
            <ul className="web-doc-bullet-list">
              {article.corrections.map((correction, index) => (
                <li key={`${correction.date}-${index}`}>
                  <time dateTime={correction.date}>{correction.date}</time>:{" "}
                  {correction.text}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </footer>
    </article>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { docTopics } from "@/lib/content/docs";
import { mcpTools } from "@/lib/content/docs-pages";
import { launchTruth } from "@/lib/content/launch-facts";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { pillars } from "@/lib/content/pillars";
import {
  pillarSentences,
  productGroups,
  type ProductEntry,
  type ProductSource,
} from "@/lib/content/product-tasks";

export const metadata: Metadata = {
  title: { absolute: "What Ledgerful does, by task" },
  description: pageDescriptions.product,
  alternates: { canonical: "/product" },
  openGraph: { url: "/product", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

function topicFor(title: string) {
  const topic = docTopics.find((candidate) => candidate.title === title);
  if (!topic) throw new Error(`Product task refers to a missing docs topic: ${title}`);
  return topic;
}

function summaryFor(source: ProductSource): string {
  if (source.kind === "topic") return topicFor(source.title).summary;
  if (source.kind === "text") return source.text;
  if (source.kind === "tool") {
    const tool = mcpTools.find((candidate) => candidate.name === source.name);
    if (!tool) throw new Error(`Product task refers to a missing MCP tool: ${source.name}`);
    return tool.description;
  }
  const pillar = pillars.find((candidate) => candidate.id === source.id);
  if (!pillar) throw new Error(`Product task refers to a missing pillar: ${source.id}`);
  if (source.sentence === undefined) return pillar.description;
  const sentence = pillarSentences(pillar.description)[source.sentence];
  if (!sentence) throw new Error(`Pillar ${source.id} has no sentence ${source.sentence}`);
  return sentence;
}

function TaskEntry({ entry }: { entry: ProductEntry }) {
  const topic = topicFor(entry.topic);
  return (
    <li className="feature-row product-entry" id={entry.id}>
      <div className="product-entry-body">
        <h3>{entry.task}</h3>
        <p>{summaryFor(entry.summary)}</p>
        {entry.commands.length > 0 ? (
          <ul className="product-commands" aria-label="Commands">
            {entry.commands.map((command) => (
              <li key={command}>
                <code>{command}</code>
              </li>
            ))}
          </ul>
        ) : null}
        {entry.note ? <p>{entry.note.text}</p> : null}
        <ul className="product-links">
          {entry.links.map((link) => (
            <li key={link.href}>
              {link.href.startsWith("#") ? (
                <a className="inline-link" href={link.href}>
                  {link.label}
                </a>
              ) : (
                <Link className="inline-link" href={link.href}>
                  {link.label}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
      <StatusPill maturity={topic.maturity} deployment={topic.deployment} />
    </li>
  );
}

export default function ProductPage() {
  const { release } = launchTruth.facts;
  return (
    <PageShell>
      <section className="page-hero compact">
        <p className="hero-kicker">Product</p>
        <h1>Start from the task you have.</h1>
        <p>
          Pick a task to see what Ledgerful does for it, whether it is available today and which
          guide to open.
        </p>
        <nav className="product-jump-nav" aria-label="Product tasks">
          <ul className="product-jump">
            {productGroups.map((group) => (
              <li key={group.id}>
                <a href={`#${group.id}`}>{group.label}</a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      {productGroups.map((group) => (
        <section className="content-band" id={group.id} key={group.id}>
          <SectionHeading title={group.label}>{group.question}</SectionHeading>
          <p className="product-intro">{group.intro.text}</p>
          <ul className="feature-table product-list">
            {group.entries.map((entry) => (
              <TaskEntry entry={entry} key={entry.id} />
            ))}
          </ul>
        </section>
      ))}

      <section className="content-band" id="get-started">
        <SectionHeading title="Install and first commands">
          {release.tag} is the current release. The CLI guide covers install and first commands. Commands
          that no guide covers are not described on this page; <code>ledgerful --help</code> shows the
          command list of the binary you installed, and <code>ledgerful surfaces</code> lists the gated
          and empty ones.
        </SectionHeading>
        <div className="hero-actions">
          <Link href="/install" className="button-primary">
            Install Ledgerful
          </Link>
          <Link href="/docs/cli" className="button-secondary">
            First commands
          </Link>
          <Link href="/docs/releases" className="button-secondary">
            Verify a release download
          </Link>
        </div>
      </section>
    </PageShell>
  );
}

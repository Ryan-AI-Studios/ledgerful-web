import type { Metadata } from "next";
import { BookOpen, ArrowRight } from "lucide-react";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { docTopics } from "@/lib/content/docs";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: "Documentation",
  description: pageDescriptions.docs,
  alternates: {
    canonical: "/docs",
  },
  openGraph: {
    url: "/docs",
    images: [homeOgImage],
  },
  twitter: {
    images: [homeOgImage.url],
  },
};

const taskGroups = [
  {
    label: "Get started",
    topics: [
      "CLI install and smoke test",
      "Code search",
      "Worked example: review one change",
      "Run the demo and check the evidence",
      "Local dashboard and Change Evidence",
      "Dependency baselines and architecture checks",
    ],
  },
  {
    label: "Integrate",
    topics: [
      "MCP setup",
      "Use Ledgerful with coding agents",
      "GitHub Action setup",
      "Policy check (CI gates)",
      "Local team sync",
    ],
  },
  {
    label: "Evidence & security",
    topics: [
      "SOC 2-style evidence export",
      "Security architecture",
      "Release verification",
      "Public ledger",
    ],
  },
] as const;

export default function DocsPage() {
  const liveTopics = docTopics.filter((t) => t.maturity !== "planned");
  const pendingTopics = docTopics.filter((t) => t.maturity === "planned");

  const renderCard = (topic: (typeof docTopics)[number]) => {
    const inner = (
      <>
        <BookOpen size={22} aria-hidden="true" />
        <h3>{topic.title}</h3>
        <p>{topic.summary}</p>
        {/* A planned feature runs nowhere yet. */}
        <StatusPill
          maturity={topic.maturity}
          deployment={
            topic.maturity === "planned" && topic.deployment === "runs-locally"
              ? undefined
              : topic.deployment
          }
        />
        {topic.href ? (
          <p className="next-action">
            <ArrowRight size={16} aria-hidden="true" />
            Open guide
          </p>
        ) : (
          <p className="next-action web-note-muted-regular">
            {topic.nextAction}
          </p>
        )}
      </>
    );
    return topic.href ? (
      <Link
        key={topic.title}
        href={topic.href}
        className="doc-card-link"
      >
        <div className="doc-card-body">{inner}</div>
      </Link>
    ) : (
      <article key={topic.title} className="doc-card-static">{inner}</article>
    );
  };

  const topicsForTask = (topicTitles: readonly string[]) =>
    liveTopics.filter((t) => topicTitles.includes(t.title));

  return (
    <PageShell>
      <section className="page-hero compact">
        <p className="hero-kicker">Documentation</p>
        <h1>Install and operate Ledgerful.</h1>
        <p>
          If you are new, install the CLI first, then follow the worked example.
        </p>
      </section>
      <section className="content-band">
        <SectionHeading title="Guides" />
        {taskGroups.map((group) => {
          const groupTopics = topicsForTask(group.topics);
          return (
            <div key={group.label} className="doc-pillar-group">
              <h3 className="doc-pillar-heading">{group.label}</h3>
              <div className="doc-grid">{groupTopics.map(renderCard)}</div>
            </div>
          );
        })}
        {pendingTopics.length > 0 && (
          <>
            <p
              className="web-note-muted-large-inset"
            >
              Planned, and not available yet:
            </p>
            <div className="doc-grid">{pendingTopics.map(renderCard)}</div>
          </>
        )}
      </section>
    </PageShell>
  );
}

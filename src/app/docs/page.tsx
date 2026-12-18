import type { Metadata } from "next";
import { BookOpen, ArrowRight } from "lucide-react";
import Link from "next/link";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { StatusPill } from "@/components/status-pill";
import { docTopics } from "@/lib/content/docs";
import { launchTruth } from "@/lib/content/launch-facts";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";

export const metadata: Metadata = {
  title: "Docs — CLI, dashboard, MCP, GitHub Action, compliance, sync",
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
    description: "Install the CLI, review a worked change, try the golden-path demo, run the local dashboard, and check dependency baselines.",
    topics: [
      "CLI install and smoke test",
      "Code search",
      "Worked example: review one change",
      "Golden path (prove it yourself)",
      "Local dashboard and Change Evidence",
      "Dependency baselines and architecture checks",
    ],
  },
  {
    label: "Integrate",
    description: "Connect AI assistants and CI, and set up beta local team sync with the local engine.",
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
    description: "Export local evidence, verify releases, check the public ledger, and read the security architecture.",
    topics: [
      "SOC 2-style evidence export",
      "Security architecture",
      "Release verification",
      "Public ledger",
    ],
  },
] as const;

export default function DocsPage() {
  const { release } = launchTruth.facts;
  const liveTopics = docTopics.filter((t) => t.maturity !== "planned");
  const pendingTopics = docTopics.filter((t) => t.maturity === "planned");

  const renderCard = (topic: (typeof docTopics)[number]) => {
    const inner = (
      <>
        <BookOpen size={22} aria-hidden="true" />
        <div className="doc-card-head">
          <h3>{topic.title}</h3>
          <StatusPill maturity={topic.maturity} deployment={topic.deployment} />
        </div>
        <p>{topic.summary}</p>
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
          These guides show how to install, run, and connect Ledgerful. Each
          guide is marked when it covers a beta or planned capability so you can
          tell what is available today.
        </p>
      </section>
      <section className="content-band">
        <SectionHeading title="Documentation index">
          Find a guide by the task you need to do. Each guide shows whether it
          is available, beta, or planned.
        </SectionHeading>
        {taskGroups.map((group) => {
          const groupTopics = topicsForTask(group.topics);
          return (
            <div key={group.label} className="doc-pillar-group">
              <h3 className="doc-pillar-heading">{group.label}</h3>
              <p className="doc-pillar-desc">{group.description}</p>
              <div className="doc-grid">{groupTopics.map(renderCard)}</div>
            </div>
          );
        })}
        {pendingTopics.length > 0 && (
          <>
            <p
              className="web-note-muted-large-inset"
            >
              {release.value}. Surfaces marked planned below are not
              installable today, for example a future hosted GitHub App. The
              public self-hosted GitHub Action is available; see Integrate.
            </p>
            <div className="doc-grid">{pendingTopics.map(renderCard)}</div>
          </>
        )}
      </section>
    </PageShell>
  );
}

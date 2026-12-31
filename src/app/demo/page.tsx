import type { Metadata } from "next";
import Link from "next/link";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { DemoStepper } from "@/components/demo-stepper";
import { withCode } from "@/components/inline-code";
import { PageShell } from "@/components/page-shell";
import { SectionHeading } from "@/components/section-heading";
import { WindowBar } from "@/components/window-bar";
import { demoChapters, demoCommand, demoNotShown, type DemoStep } from "@/lib/content/demo";
import { homeOgImage, pageDescriptions } from "@/lib/content/navigation";
import { excerpt, mcpAgentSummary } from "@/lib/demo-capture.mjs";
import receipt from "../../../public/evidence/demo/receipt.json";

export const metadata: Metadata = {
  title: "Demo: one change, start to finish",
  description: pageDescriptions.demo,
  alternates: { canonical: "/demo" },
  openGraph: { url: "/demo", images: [homeOgImage] },
  twitter: { images: [homeOgImage.url] },
};

/** Read at build time; the site is a static export. */
function readCapture(file: string): string {
  return readFileSync(path.join(process.cwd(), "public", "evidence", "demo", file), "utf8");
}

const href = (file: string) => `/evidence/demo/${file}`;

function Output({ step }: { step: DemoStep }) {
  const capture = receipt.captures.find((entry) => entry.step === step.name);
  if (!capture) throw new Error(`receipt.json has no capture of ${step.name}`);
  const text = readCapture(capture.file);
  const stderrFile = "stderrFile" in capture ? capture.stderrFile : undefined;
  const parts =
    step.view === "mcp" ? [{ lines: mcpAgentSummary(text).split("\n") }] : excerpt(text, step.segments);
  const body = (
    <code>
      {parts.map((part, index) =>
        "omitted" in part ? (
          <span className="demo-gap" key={index}>
            {`[ ${part.omitted} ${part.omitted === 1 ? "line" : "lines"} left out ]\n`}
          </span>
        ) : (
          `${part.lines.join("\n")}\n`
        ),
      )}
    </code>
  );
  const label = `Output of ${capture.command}, step ${step.name}`;

  return (
    <>
      <p className="demo-command">
        <code>{capture.command}</code>
        <span className="demo-exit">exit code {capture.exitCode}</span>
      </p>
      {step.view === "file" ? (
        <div className="web-code-frame" role="region" aria-label={label} tabIndex={0}>
          <WindowBar />
          <pre className="web-code-surface">{body}</pre>
        </div>
      ) : (
        <div className="terminal-window">
          <WindowBar />
          <pre className="terminal-output" role="region" aria-label={label} tabIndex={0}>
            {body}
          </pre>
        </div>
      )}
      <p className="demo-source">
        {step.view === "mcp" ? "Taken from the captured answer: the agentSummary field, indented again. " : null}
        <a className="inline-link" href={href(capture.file)}>
          Full output
        </a>
        {stderrFile ? (
          <>
            {" · "}
            <a className="inline-link" href={href(stderrFile)}>
              Messages on stderr
            </a>
          </>
        ) : null}
      </p>
    </>
  );
}

export default function DemoPage() {
  return (
    <PageShell>
      <section className="page-hero compact">
        <Breadcrumbs name="Demo" href="/demo" trail={[{ name: "Home", href: "/" }, { name: "Demo", href: "/demo" }]} />
        <h1>Follow one change, without installing</h1>
        <p>
          A small shop project, from setup to signed records. Every command and output here was
          captured from Ledgerful {receipt.engineTag} on {receipt.date}. Long outputs are cut at whole
          lines, and each one links to the full file. Tables are drawn with plain characters here; your
          terminal may draw them with lines.
        </p>
        <p className="demo-source">
          <a className="inline-link" href={receipt.runUrl} target="_blank" rel="noopener noreferrer">
            The run that made these captures
          </a>
          {" · "}
          <a className="inline-link" href={href("receipt.json")}>
            Receipt with the SHA-256 of each file
          </a>
        </p>
      </section>

      <div className="content-band">
        <DemoStepper chapters={demoChapters.map(({ id, title }) => ({ id, title }))}>
          {demoChapters.map((chapter, index) => {
            const previous = demoChapters[index - 1];
            const next = demoChapters[index + 1];
            return (
              <section className="demo-chapter" id={chapter.id} key={chapter.id} tabIndex={-1} aria-labelledby={`${chapter.id}-title`}>
                <h2 id={`${chapter.id}-title`}>{chapter.title}</h2>
                <p>{withCode(chapter.intro)}</p>
                {chapter.steps.map((step) => (
                  <div className="demo-step" key={step.name}>
                    <h3>{withCode(step.question)}</h3>
                    <Output step={step} />
                    <p>{withCode(step.answer)}</p>
                  </div>
                ))}
                {chapter.pictures?.map((picture) => {
                  const image = receipt.dashboard.find((entry) => entry.name === picture.name);
                  if (!image) throw new Error(`receipt.json has no picture of ${picture.name}`);
                  return (
                    <div className="demo-step" key={picture.name}>
                      <h3>{picture.title}</h3>
                      <figure className="evidence-frame">
                        <WindowBar />
                        <picture>
                          <source srcSet={href(image.avif)} type="image/avif" />
                          <source srcSet={href(image.webp)} type="image/webp" />
                          <img
                            loading="lazy"
                            decoding="async"
                            className="evidence-frame-media"
                            src={href(image.webp)}
                            alt={picture.alt}
                            width={image.width}
                            height={image.height}
                          />
                        </picture>
                        <figcaption className="evidence-frame-meta">
                          <span className="evidence-frame-caption">Local dashboard · sample shop project · {receipt.date}</span>
                          <a className="inline-link" href={href(image.file)}>
                            View raw screenshot
                          </a>
                        </figcaption>
                      </figure>
                      <p>{withCode(picture.answer)}</p>
                    </div>
                  );
                })}
                <nav className="demo-pager" aria-label={`Chapters next to ${chapter.title}`}>
                  {previous ? (
                    <a className="button-secondary" href={`#${previous.id}`}>
                      Previous: {previous.title}
                    </a>
                  ) : null}
                  {next ? (
                    <a className="button-secondary demo-pager-next" href={`#${next.id}`}>
                      Next: {next.title}
                    </a>
                  ) : null}
                </nav>
              </section>
            );
          })}
        </DemoStepper>
      </div>

      <section className="content-band" id="not-in-this-demo">
        <SectionHeading title="Not in this demo" />
        <ul className="web-doc-bullet-list">
          {demoNotShown.map((item) => (
            <li key={item.href}>
              {item.text}{" "}
              <Link className="inline-link" href={item.href}>
                {item.link}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="content-band" id="try-it">
        <SectionHeading title="Try it yourself" />
        <p>
          After you install, <code>{demoCommand}</code> makes a sample repository on your own machine,
          with signed records and a demo evidence export, and keeps it for you to open.
        </p>
        <div className="hero-actions">
          <Link className="button-primary" href="/install">
            Install Ledgerful
          </Link>
          <Link className="button-secondary" href="/docs/golden-path">
            Run the demo on your machine
          </Link>
        </div>
      </section>
    </PageShell>
  );
}

import { artifactPreviews, type ArtifactPreviewId } from "./captured-evidence";

/** Render the typed verification display or an excerpt from the signed sample. */
export function ArtifactPreview({
  id,
  className,
}: {
  id: ArtifactPreviewId;
  className?: string;
}) {
  const panel = artifactPreviews[id];
  const windowClassName = className
    ? `terminal-window annotated ${className}`
    : "terminal-window annotated";

  return (
    <div
      className={windowClassName}
      aria-label={`${panel.caption}: ${panel.sourceLabel}`}
    >
      <div className="terminal-bar" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      {"summary" in panel ? (
        <>
          <section
            className="terminal-derived"
            aria-label={panel.summary.label}
          >
            <p className="terminal-section-label">{panel.summary.label}</p>
            <ul className="terminal-derived-list">
              {panel.summary.lines.map((line, i) => (
                <li key={`${id}-summary-${i}`}>
                  <code>{line}</code>
                </li>
              ))}
            </ul>
          </section>
          <section
            className="terminal-excerpt"
            aria-label={panel.excerpt.label}
          >
            <p className="terminal-section-label">{panel.excerpt.label}</p>
            <pre>
              {panel.excerpt.lines.map((line, i) => (
                <code key={`${id}-excerpt-${i}`}>{line}</code>
              ))}
            </pre>
          </section>
        </>
      ) : (
        <pre
          className={id === "evidenceExport" ? "terminal-json" : undefined}
          tabIndex={id === "evidenceExport" ? 0 : undefined}
          role={id === "evidenceExport" ? "region" : undefined}
          aria-label={
            id === "evidenceExport" ? `${panel.caption}, scrollable` : undefined
          }
        >
          {panel.lines.map((line, i) => (
            <code key={`${id}-${i}`}>{line}</code>
          ))}
        </pre>
      )}
      <div className="terminal-annotation">
        <span className="terminal-caption">{panel.caption}</span>
        <span className="terminal-meta">{panel.sourceLabel}</span>
      </div>
    </div>
  );
}

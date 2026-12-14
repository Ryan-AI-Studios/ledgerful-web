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
      aria-label={`${panel.caption} — ${panel.sourceLabel}`}
    >
      <div className="terminal-bar" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <pre>
        {panel.lines.map((line, i) => (
          <code key={`${id}-${i}`}>{line}</code>
        ))}
      </pre>
      <div className="terminal-annotation">
        <span className="terminal-caption">{panel.caption}</span>
        <span className="terminal-meta">{panel.sourceLabel}</span>
      </div>
    </div>
  );
}

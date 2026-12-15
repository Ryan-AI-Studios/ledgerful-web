import {
  capturedEvidence,
  captureDate,
  captureReceiptUrl,
  captureRunUrl,
  captureTag,
  panelOrder,
} from "./captured-evidence";

export function EvidencePanel() {
  return (
    <div className="evidence-panel" aria-label="Sample CLI output from the sample invoice-service repo">
      {panelOrder.map((id) => {
        const panel = capturedEvidence[id];
        return (
          <div
            key={id}
            className="terminal-window annotated"
            aria-label={`${panel.description} — ${panel.command}`}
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
              <span className="terminal-caption">
                {panel.description}
              </span>
              <span className="terminal-meta">{panel.command}</span>
            </div>
          </div>
        );
      })}
      <p className="evidence-caption">
        <span>
          Sample output from <strong>{captureTag}</strong> on Linux · sample invoice-service repo · {captureDate}.{" "}
          <a href={captureReceiptUrl} className="inline-link">Capture receipt</a>
          {" · "}
          <a href={captureRunUrl} className="inline-link">View the hosted capture run</a>.
        </span>
      </p>
    </div>
  );
}

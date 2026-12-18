import Link from "next/link";
import { ScrollableTable } from "@/components/scrollable-table";
import type {
  ChangeExample,
  ChangeExampleVerificationTotals,
} from "@/lib/change-example";

export type ChangeExampleHeadingLevel = 2 | 3 | 4 | 5 | 6;

function Unavailable({ label, reason }: { label: string; reason: string }) {
  return (
    <p className="change-example-unavailable">
      <strong>{label}: Unavailable.</strong> {reason}
    </p>
  );
}

function verificationSummary(totals: ChangeExampleVerificationTotals): string {
  const parts = [
    `${totals.planned} planned`,
    `${totals.recorded} recorded`,
    `${totals.passed} passed`,
  ];
  if (totals.failed > 0) parts.push(`${totals.failed} failed`);
  return parts.join(", ");
}

export function ChangeExampleSummary({
  example,
  headingLevel = 2,
  heading = "Example change at a glance",
  label,
  linkHref = "/docs/change-review",
  linkLabel = "Open the full change review",
}: {
  example: ChangeExample;
  headingLevel?: ChangeExampleHeadingLevel;
  heading?: string;
  label?: string;
  linkHref?: string;
  linkLabel?: string;
}) {
  const HeadingTag = `h${headingLevel}` as "h2" | "h3" | "h4" | "h5" | "h6";
  const headingId = `change-example-summary-title-${headingLevel}`;
  const editedFile =
    example.editedFiles.state === "available"
      ? example.editedFiles.value.find((file) => file.role === "Edited file") ??
        example.editedFiles.value[0] ??
        null
      : null;
  const callers = example.callers.state === "available" ? example.callers.value : null;
  const addedDependency =
    example.addedDependency.state === "available" ? example.addedDependency.value : null;
  const totals =
    example.verificationTotals.state === "available" ? example.verificationTotals.value : null;

  return (
    <section className="change-example-summary" aria-labelledby={headingId}>
      {label ? <p className="hero-visual-label change-example-summary-label">{label}</p> : null}
      <HeadingTag id={headingId} className="change-example-summary-title">
        {heading}
      </HeadingTag>
      <dl className="change-example-summary-grid">
        <div>
          <dt>Edited file</dt>
          <dd>
            {editedFile ? (
              <code>{editedFile.path}</code>
            ) : example.editedFiles.state === "unavailable" ? (
              <Unavailable label="Edited file" reason={example.editedFiles.reason} />
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Callers</dt>
          <dd>
            {callers ? (
              <span className="change-example-summary-callers">
                {callers.map((caller) => (
                  <code key={caller.sourceField}>{caller.path}</code>
                ))}
              </span>
            ) : example.callers.state === "unavailable" ? (
              <Unavailable label="Callers" reason={example.callers.reason} />
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Added dependency</dt>
          <dd>
            {addedDependency ? (
              <>
                <code>{addedDependency.from}</code> → <code>{addedDependency.to}</code> (
                {addedDependency.className})
              </>
            ) : example.addedDependency.state === "unavailable" ? (
              <Unavailable
                label="Added dependency"
                reason={example.addedDependency.reason}
              />
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Commands</dt>
          <dd>
            {totals ? (
              verificationSummary(totals)
            ) : example.verificationTotals.state === "unavailable" ? (
              <Unavailable
                label="Verification totals"
                reason={example.verificationTotals.reason}
              />
            ) : null}
          </dd>
        </div>
      </dl>
      {linkHref.startsWith("#") ? (
        <a href={linkHref} className="change-example-summary-link">
          {linkLabel}
        </a>
      ) : (
        <Link href={linkHref} className="change-example-summary-link">
          {linkLabel}
        </Link>
      )}
    </section>
  );
}

export function ChangeExamplePaths({ example }: { example: ChangeExample }) {
  const unavailableFacts: Array<{ label: string; reason: string }> = [];
  if (example.editedFiles.state === "unavailable") {
    unavailableFacts.push({ label: "Edited file", reason: example.editedFiles.reason });
  }
  if (example.callers.state === "unavailable") {
    unavailableFacts.push({ label: "Callers", reason: example.callers.reason });
  }
  if (example.addedDependency.state === "unavailable") {
    unavailableFacts.push({
      label: "Added dependency",
      reason: example.addedDependency.reason,
    });
  }
  if (example.couplings.state === "unavailable") {
    unavailableFacts.push({
      label: "Often changed together",
      reason: example.couplings.reason,
    });
  }

  return (
    <div className="change-example-detail">
      <h3 className="doc-subhead">Observed paths</h3>
      <p className="change-example-intro">
        Each row shows one path the capture recorded, its main role, the command that reported
        it and the exact recorded value.
      </p>
      <p className="change-example-note">
        Often changed together is history from past commits, not a dependency.
      </p>
      {example.observedPaths.length > 0 ? (
        <div className="change-example-paths">
          {example.observedPaths.map((row) => (
            <details
              className="change-example-path"
              name="change-example-path"
              key={row.path}
            >
              <summary className="change-example-path-summary">
                <span className="change-example-path-name">
                  <code>{row.path}</code>
                </span>
                <span className="change-example-path-role">{row.roleLabel}</span>
              </summary>
              <div className="change-example-path-panel">
                <p className="change-example-panel-title">
                  Evidence for <code>{row.path}</code>: {row.roles.join(" · ")}.
                </p>
                <ul className="change-example-evidence">
                  {row.evidence.map((entry) => (
                    <li key={`${entry.sourceField} ${entry.recordedValue} ${entry.meaning}`}>
                      <p className="change-example-evidence-meaning">{entry.meaning}</p>
                      <dl className="change-example-evidence-grid">
                        <div>
                          <dt>Command</dt>
                          <dd>
                            <code>{entry.command}</code>
                          </dd>
                        </div>
                        <div>
                          <dt>Source</dt>
                          <dd>
                            <code>{entry.sourceFile}</code>{" "}
                            <code>{entry.sourceField}</code>
                          </dd>
                        </div>
                        <div>
                          <dt>Recorded value</dt>
                          <dd>
                            <code>{entry.recordedValue}</code>
                          </dd>
                        </div>
                      </dl>
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          ))}
        </div>
      ) : null}
      {unavailableFacts.map((fact) => (
        <Unavailable key={fact.label} label={fact.label} reason={fact.reason} />
      ))}
    </div>
  );
}

export function ChangeExampleCommands({ example }: { example: ChangeExample }) {
  const planned = example.plannedCommands;
  return (
    <div className="change-example-commands">
      <div className="change-example-command-group">
        <h3 className="doc-subhead">
          {planned.state === "available"
            ? "Planned commands (dry run, nothing executed)"
            : "Planned commands"}
        </h3>
        {planned.state === "available" ? (
          <>
            <p className="change-example-command-line">
              <strong>Dry run command:</strong> <code>{planned.value.command}</code>
            </p>
            <ScrollableTable
              label="Planned commands from the dry run, horizontally scrollable"
              variant="wrapper"
            >
              <table className="trust-table" aria-label="Planned commands from the dry run">
                <thead>
                  <tr>
                    <th scope="col">Command</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {planned.value.steps.map((step) => (
                    <tr key={`${step.sourceField} ${step.command}`}>
                      <td>
                        <code>{step.command}</code>
                      </td>
                      <td>{step.statusLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
          </>
        ) : (
          <Unavailable label="Planned commands" reason={planned.reason} />
        )}
      </div>

      <div className="change-example-command-group">
        <h3 className="doc-subhead">Recorded results</h3>
        {example.recordedResults.state === "available" ? (
          <>
            <p className="change-example-command-line">
              <strong>Recorded command:</strong>{" "}
              <code>{example.recordedResults.value.command}</code>
            </p>
            <ScrollableTable
              label="Recorded command results, horizontally scrollable"
              variant="wrapper"
            >
              <table className="trust-table" aria-label="Recorded command results">
                <thead>
                  <tr>
                    <th scope="col">Command</th>
                    <th scope="col">Exit code</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {example.recordedResults.value.steps.map((step) => (
                    <tr key={`${step.sourceField} ${step.command}`}>
                      <td>
                        <code>{step.command}</code>
                      </td>
                      <td>
                        <code>{step.exitCode}</code>
                      </td>
                      <td>{step.statusLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollableTable>
            {example.verificationTotals.state === "available" ? (
              <p className="doc-caption">
                {verificationSummary(example.verificationTotals.value)}. A recorded pass is
                the exit code that command returned. It does not show that the change is
                correct.
              </p>
            ) : (
              <Unavailable
                label="Verification totals"
                reason={example.verificationTotals.reason}
              />
            )}
          </>
        ) : (
          <>
            <Unavailable
              label="Recorded results"
              reason={example.recordedResults.reason}
            />
            {example.verificationTotals.state === "unavailable" ? (
              <Unavailable
                label="Verification totals"
                reason={example.verificationTotals.reason}
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

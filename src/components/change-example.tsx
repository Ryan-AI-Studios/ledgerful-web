import Link from "next/link";
import { ScrollableTable } from "@/components/scrollable-table";
import type {
  ChangeExample,
  ChangeExampleVerificationTotals,
} from "@/lib/change-example";

export type ChangeExampleHeadingLevel = 2 | 3 | 4 | 5 | 6;

type ChangeDiagramNodeRole = "caller" | "edited" | "target";

type ChangeDiagramNode = {
  path: string;
  directory: string;
  name: string;
  role: ChangeDiagramNodeRole;
};

export type ChangeExampleDiagramModel = {
  callers: ChangeDiagramNode[];
  edited: ChangeDiagramNode;
  added: ChangeDiagramNode;
  addedClass: string;
};

function splitChangePath(path: string): { directory: string; name: string } {
  const slash = path.lastIndexOf("/");
  if (slash < 0) return { directory: "", name: path };
  return { directory: path.slice(0, slash + 1), name: path.slice(slash + 1) };
}

function diagramNode(path: string, role: ChangeDiagramNodeRole): ChangeDiagramNode {
  return { path, role, ...splitChangePath(path) };
}

/**
 * Build the homepage change schematic only when the recorded edited file,
 * two callers and one added dependency are all available and agree with each
 * other: the added edge must leave the edited file, and the four paths must
 * be distinct so the diagram never has to invent a node, merge a label or
 * imply a relationship the capture did not record.
 */
export function buildChangeExampleDiagram(
  example: ChangeExample,
): ChangeExampleDiagramModel | null {
  if (
    example.editedFiles.state !== "available" ||
    example.callers.state !== "available" ||
    example.addedDependency.state !== "available"
  ) {
    return null;
  }

  const editedFile =
    example.editedFiles.value.find((file) => file.role === "Edited file") ??
    example.editedFiles.value[0] ??
    null;
  if (!editedFile || editedFile.path.length === 0) return null;

  const callerPaths = example.callers.value.map((caller) => caller.path);
  if (callerPaths.length !== 2 || callerPaths.some((path) => path.length === 0)) {
    return null;
  }

  const dependency = example.addedDependency.value;
  if (dependency.className !== "added" || dependency.to.length === 0) return null;
  if (dependency.from !== editedFile.path) return null;

  const distinctPaths = new Set([editedFile.path, dependency.to, ...callerPaths]);
  if (distinctPaths.size !== 4) return null;

  const nodes = [editedFile.path, dependency.to, ...callerPaths].map((path) =>
    splitChangePath(path),
  );
  if (nodes.some((node) => node.name.length === 0)) return null;

  return {
    callers: callerPaths.map((path) => diagramNode(path, "caller")),
    edited: diagramNode(editedFile.path, "edited"),
    added: diagramNode(dependency.to, "target"),
    addedClass: dependency.className,
  };
}

function ChangeExampleDiagram({ model }: { model: ChangeExampleDiagramModel }) {
  const nodes = [
    { node: model.callers[0], x: 1, y: 8, width: 146 },
    { node: model.callers[1], x: 1, y: 156, width: 146 },
    { node: model.edited, x: 187, y: 82, width: 148 },
    { node: model.added, x: 373, y: 82, width: 146 },
  ];
  const labels = { caller: "Caller", edited: "Edited file", target: "Dependency" };

  return (
    <div className="change-example-diagram" aria-hidden="true">
      <svg
        className="change-diagram"
        viewBox="0 0 520 236"
        role="presentation"
        focusable="false"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid meet"
      >
        <g className="change-diagram-guides">
          <line className="change-diagram-guide" x1="74" y1="8" x2="74" y2="228" />
          <line className="change-diagram-guide" x1="261" y1="8" x2="261" y2="228" />
          <line className="change-diagram-guide" x1="446" y1="8" x2="446" y2="228" />
          <line
            className="change-diagram-guide change-diagram-guide--axis"
            x1="0"
            y1="118"
            x2="520"
            y2="118"
          />
        </g>

        <g className="change-diagram-edges">
          <path
            className="change-diagram-edge change-diagram-edge--caller"
            d="M 147 44 H 163 Q 167 44 167 48 V 105 Q 167 109 171 109 H 179"
          />
          <path
            className="change-diagram-edge change-diagram-edge--caller"
            d="M 147 192 H 163 Q 167 192 167 188 V 131 Q 167 127 171 127 H 179"
          />
          <path
            className="change-diagram-edge change-diagram-edge--added"
            d="M 335 118 H 365"
          />
        </g>

        <g className="change-diagram-arrowheads">
          <path
            className="change-diagram-arrowhead change-diagram-arrowhead--caller"
            d="M 187 109 L 179 105 L 179 113 Z"
          />
          <path
            className="change-diagram-arrowhead change-diagram-arrowhead--caller"
            d="M 187 127 L 179 123 L 179 131 Z"
          />
          <path
            className="change-diagram-arrowhead change-diagram-arrowhead--added"
            d="M 373 118 L 365 114 L 365 122 Z"
          />
        </g>

        <g className="change-diagram-added-marker">
          <circle cx="354" cy="118" r="8.5" />
          <path d="M 350.5 118 H 357.5 M 354 114.5 V 121.5" />
        </g>
        <text
          className="change-diagram-added-label"
          x="354"
          y="173"
          textAnchor="middle"
        >
          {model.addedClass}
        </text>

        {nodes.map(({ node, x, y, width }) => (
          <g
            className={`change-diagram-node change-diagram-node--${node.role}`}
            key={node.path}
          >
            <rect
              className="change-diagram-node-rect"
              x={x}
              y={y}
              width={width}
              height="72"
              rx="6"
            />
            <text className="change-diagram-node-role" x={x + 12} y={y + 18}>
              {labels[node.role]}
            </text>
            {node.directory ? (
              <text className="change-diagram-node-dir" x={x + 12} y={y + 40}>
                {node.directory}
              </text>
            ) : null}
            <text className="change-diagram-node-name" x={x + 12} y={y + 63}>
              {node.name}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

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
  showDiagram = false,
}: {
  example: ChangeExample;
  headingLevel?: ChangeExampleHeadingLevel;
  heading?: string;
  label?: string;
  linkHref?: string;
  linkLabel?: string;
  showDiagram?: boolean;
}) {
  const HeadingTag = `h${headingLevel}` as "h2" | "h3" | "h4" | "h5" | "h6";
  const headingId = `change-example-summary-title-${headingLevel}`;
  const diagram = showDiagram ? buildChangeExampleDiagram(example) : null;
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
      {diagram ? <ChangeExampleDiagram model={diagram} /> : null}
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
                {callers.map((caller, index) => (
                  <span key={caller.sourceField}>
                    <code>{caller.path}</code>
                    {index < callers.length - 1 ? "," : null}
                  </span>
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

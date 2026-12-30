import type { ReactNode } from "react";

/** Text with `backtick` parts shown as code. */
export function withCode(text: string): ReactNode {
  return text.split("`").map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className={/^--[a-z-]+$/.test(part) ? "web-nowrap" : undefined}>
        {part}
      </code>
    ) : (
      part
    ),
  );
}

/** Text whose command flags never break after their dashes. */
export function keepFlags(text: string): ReactNode {
  return text.split(/(--[a-z][a-z-]*)/).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="web-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

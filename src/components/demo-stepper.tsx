"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent, ReactNode } from "react";

/**
 * The chapter list of /demo. Every chapter is in the HTML and the list items
 * are plain links to them, so without script the page reads top to bottom.
 * With script the stylesheet shows only the chapter marked `data-current`,
 * which follows the address hash.
 */

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const readHash = () => window.location.hash.slice(1);
const noHash = () => "";
const noSubscribe = () => () => {};

export function DemoStepper({
  chapters,
  children,
}: {
  chapters: { id: string; title: string }[];
  children: ReactNode;
}) {
  const hash = useSyncExternalStore(subscribe, readHash, noHash);
  const enhanced = useSyncExternalStore(noSubscribe, () => true, () => false);
  // A hash that names no chapter, such as the skip link's, keeps the one shown.
  const [last, setLast] = useState(chapters[0]!.id);
  const current = chapters.some((chapter) => chapter.id === hash) ? hash : last;
  if (current !== last) setLast(current);
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);

  useEffect(() => {
    const element = root.current;
    if (!element || !enhanced) return;
    let section: HTMLElement | null = null;
    for (const node of element.querySelectorAll<HTMLElement>(".demo-chapter")) {
      const isCurrent = node.id === current;
      node.toggleAttribute("data-current", isCurrent);
      if (isCurrent) section = node;
    }
    const first = shown.current === null;
    shown.current = current;
    // A link pointed at a chapter that was still hidden, so bring it into view.
    const linked = window.location.hash === `#${current}`;
    if (linked && (first || element.getBoundingClientRect().top < 0)) {
      element.scrollIntoView({ block: "start" });
    }
    // Previous and next are inside the chapter that just closed: keep the focus.
    const active = document.activeElement;
    if (!first && section && (active === document.body || active?.closest(".demo-chapter:not([data-current])"))) {
      section.focus({ preventScroll: true });
    }
  }, [current, enhanced]);

  function onKeyDown(event: KeyboardEvent<HTMLOListElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? -1
          : 0;
    if (!step) return;
    const links = [...event.currentTarget.querySelectorAll("a")];
    const from = links.indexOf(document.activeElement as HTMLAnchorElement);
    const next = links[from + step];
    if (from < 0 || !next) return;
    event.preventDefault();
    next.focus();
    next.click();
  }

  return (
    <div className="demo-stepper" data-enhanced={enhanced ? "" : undefined} ref={root}>
      <nav className="demo-nav" aria-label="Demo chapters">
        {/* Arrow keys work only here, while a link of the list has the focus. */}
        <ol onKeyDown={onKeyDown}>
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <a href={`#${chapter.id}`} aria-current={enhanced && chapter.id === current ? "step" : undefined}>
                <span className="demo-nav-title">{chapter.title}</span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="demo-chapters">{children}</div>
    </div>
  );
}

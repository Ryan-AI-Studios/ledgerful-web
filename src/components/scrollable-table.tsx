"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type ScrollableTableVariant = "wrapper" | "scroll" | "diagram";

const VARIANT_CLASS: Record<ScrollableTableVariant, string> = {
  wrapper: "table-scroll-wrapper",
  scroll: "table-scroll",
  diagram: "diagram-scroll",
};

/**
 * Horizontal scroll container for a wide table or diagram.
 *
 * The server output is always a named, focusable region, so a reader without
 * JavaScript can reach the table. After hydration, ResizeObserver measures the
 * wrapper and its content. The region attributes stay only while the table
 * overflows. A fitted region keeps tabindex until blur, so focus is never
 * removed from the element that holds it.
 */
export function ScrollableTable({
  label,
  children,
  className,
  spacing,
  variant = "wrapper",
}: {
  label: string;
  children: ReactNode;
  className?: string;
  /** Class for the space around the cue and the container together. */
  spacing?: string;
  variant?: ScrollableTableVariant;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const lastOverflow = useRef<boolean | null>(null);
  const [isRegion, setIsRegion] = useState(true);
  // The cue shows only after a measurement found more table to the side.
  const [hasMore, setHasMore] = useState(false);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const content = wrapper.querySelector("table, svg");
    if (!content) return;

    let cancelled = false;

    const measure = () => {
      if (cancelled) return;
      // A closed disclosure has no layout box. Leave the server state alone
      // until the wrapper has a real width.
      if (wrapper.clientWidth === 0) return;
      const overflows = wrapper.scrollWidth > wrapper.clientWidth;
      lastOverflow.current = overflows;
      setHasMore(overflows);
      if (overflows) {
        setIsRegion(true);
      } else if (document.activeElement !== wrapper) {
        setIsRegion(false);
      }
    };

    const handleBlur = () => {
      if (lastOverflow.current === false) setIsRegion(false);
    };

    measure();
    wrapper.addEventListener("blur", handleBlur);

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(wrapper);
      observer.observe(content);
    }
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure, () => {});

    return () => {
      cancelled = true;
      wrapper.removeEventListener("blur", handleBlur);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const baseClass = VARIANT_CLASS[variant];
  const resolvedClassName = className ? `${baseClass} ${className}` : baseClass;

  return (
    <div className={spacing ? `table-scroll-frame ${spacing}` : "table-scroll-frame"}>
      {/* On a narrow screen the line keeps its space, so nothing moves. */}
      <p className="table-scroll-hint" data-more={hasMore} aria-hidden="true">
        {variant === "diagram" ? "Scroll the diagram →" : "Scroll the table →"}
      </p>
      <div
        ref={wrapperRef}
        className={resolvedClassName}
        role={isRegion ? "region" : undefined}
        tabIndex={isRegion ? 0 : undefined}
        aria-label={isRegion ? label : undefined}
      >
        {children}
      </div>
    </div>
  );
}

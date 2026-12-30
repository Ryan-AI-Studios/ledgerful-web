"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type ScrollableTableVariant = "wrapper" | "scroll";

const VARIANT_CLASS: Record<ScrollableTableVariant, string> = {
  wrapper: "table-scroll-wrapper",
  scroll: "table-scroll",
};

/**
 * Horizontal scroll container for a wide table.
 *
 * The server output is always a named, focusable region, so a reader without
 * JavaScript can reach the table. After hydration, ResizeObserver measures the
 * wrapper and table. The region attributes stay only while the table
 * overflows. A fitted region keeps tabindex until blur, so focus is never
 * removed from the element that holds it.
 */
export function ScrollableTable({
  label,
  children,
  className,
  variant = "wrapper",
}: {
  label: string;
  children: ReactNode;
  className?: string;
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
    const table = wrapper.querySelector("table");
    if (!table) return;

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
      observer.observe(table);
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
    <>
      {hasMore ? (
        <p className="table-scroll-hint" aria-hidden="true">
          Scroll the table →
        </p>
      ) : null}
      <div
        ref={wrapperRef}
        className={resolvedClassName}
        role={isRegion ? "region" : undefined}
        tabIndex={isRegion ? 0 : undefined}
        aria-label={isRegion ? label : undefined}
      >
        {children}
      </div>
    </>
  );
}

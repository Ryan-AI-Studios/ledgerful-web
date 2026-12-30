"use client";

import Link from "next/link";
import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { changeReach } from "@/lib/content/change-reach";

/** `still` is the finished drawing, also what is served without JavaScript. */
type Stage = "still" | "waiting" | "playing";

type Box = {
  step: 1 | 2;
  title: string;
  detail: string;
  x: number;
  y: number;
  width: number;
  passed?: boolean;
};

type Edge = { step: 1 | 2; d: string };

const { edited, callers, tests, route, check } = changeReach;
const testCount = `${tests.names.length} tests`;

/** The place of an item among those of its step: the order its line starts. */
function lag(items: { step: 1 | 2 }[], index: number) {
  return items.slice(0, index).filter(({ step }) => step === items[index]?.step).length;
}

function Boxes({ boxes, height }: { boxes: Box[]; height: number }) {
  return boxes.map(({ step, title, detail, x, y, width, passed }, index) => (
    <g className={`reach-node reach-node--${step} reach-lag--${lag(boxes, index)}`} key={title}>
      <rect className="reach-node-rect" x={x} y={y} width={width} height={height} rx="7" />
      <text className="reach-node-title" x={x + 16} y={y + height / 2 - 6}>
        {title}
      </text>
      <text className="reach-node-detail" x={x + 16} y={y + height / 2 + 17}>
        {detail}
      </text>
      {passed ? (
        <path
          className="reach-tick"
          pathLength={1}
          d={`M ${x + width - 34} ${y + height / 2} l 6 6 l 11 -12`}
        />
      ) : null}
    </g>
  ));
}

function Edges({ edges }: { edges: Edge[] }) {
  return edges.map(({ step, d }, index) => (
    <g key={d}>
      <path className="reach-track" d={d} />
      <path
        className={`reach-edge reach-edge--${step} reach-lag--${lag(edges, index)}`}
        pathLength={1}
        d={d}
      />
    </g>
  ));
}

const wideBoxes: Box[] = [
  { step: 1, title: callers[0].name, detail: callers[0].path, x: 574, y: 24, width: 228 },
  { step: 1, title: callers[1].name, detail: callers[1].path, x: 574, y: 144, width: 228 },
  { step: 1, title: testCount, detail: tests.path, x: 574, y: 264, width: 228 },
  { step: 2, title: route, detail: "Affected route", x: 894, y: 24, width: 225 },
  // No line leads here: the record does not say which tests the command ran.
  { step: 2, title: check, detail: "Passed", x: 894, y: 264, width: 225, passed: true },
];

const wideEdges: Edge[] = [
  { step: 1, d: "M 486 182 H 518 Q 530 182 530 170 V 74 Q 530 62 542 62 H 574" },
  { step: 1, d: "M 486 182 H 574" },
  { step: 1, d: "M 486 182 H 518 Q 530 182 530 194 V 290 Q 530 302 542 302 H 574" },
  { step: 2, d: "M 802 62 H 894" },
];

function WideDrawing() {
  return (
    <svg className="reach-svg reach-svg--wide" viewBox="0 0 1120 364" focusable="false">
      <Edges edges={wideEdges} />
      <rect className="reach-editor" x="1" y="40" width="485" height="284" rx="9" />
      <path className="reach-editor-rule" d="M 1 86 H 486" />
      <text className="reach-editor-path" x="20" y="69">
        {edited.path}
      </text>
      <text className="reach-editor-role" x="466" y="69" textAnchor="end">
        Edited file
      </text>
      {/* Two spaces of common indent are left out, so that the text can be larger. */}
      <g className="reach-code">
        <text x="20" y="130">{edited.before[0].slice(2)}</text>
        <text x="20" y="164">{edited.before[1].slice(2)}</text>
        <rect className="reach-added" x="1" y="182" width="485" height="36" />
        <text className="reach-added-text" x="20" y="206">{edited.added.slice(2)}</text>
        <rect className="reach-cover" x="18" y="185" width="466" height="30" />
        <text x="20" y="244">{edited.after.slice(2)}</text>
      </g>
      <text className="reach-editor-role" x="20" y="300">
        in {edited.name}
      </text>
      <Boxes boxes={wideBoxes} height={76} />
    </svg>
  );
}

const narrowBoxes: Box[] = [
  { step: 1, title: callers[0].name, detail: callers[0].path, x: 40, y: 218, width: 279 },
  { step: 2, title: route, detail: "Affected route", x: 76, y: 294, width: 243 },
  { step: 1, title: callers[1].name, detail: callers[1].path, x: 40, y: 386, width: 279 },
  { step: 1, title: testCount, detail: tests.path, x: 40, y: 478, width: 279 },
  { step: 2, title: check, detail: "Passed", x: 1, y: 563, width: 318, passed: true },
];

const narrowEdges: Edge[] = [
  { step: 1, d: "M 16 186 V 238 Q 16 248 26 248 H 40" },
  { step: 1, d: "M 16 186 V 406 Q 16 416 26 416 H 40" },
  { step: 1, d: "M 16 186 V 498 Q 16 508 26 508 H 40" },
  { step: 2, d: "M 56 278 V 314 Q 56 324 66 324 H 76" },
];

function NarrowDrawing() {
  const [head, tail] = edited.added.trim().split(" = ");
  return (
    <svg className="reach-svg reach-svg--narrow" viewBox="0 0 320 624" focusable="false">
      <Edges edges={narrowEdges} />
      <rect className="reach-editor" x="1" y="1" width="318" height="185" rx="9" />
      <path className="reach-editor-rule" d="M 1 40 H 319" />
      <text className="reach-editor-path" x="14" y="26">
        {edited.path}
      </text>
      <text className="reach-editor-role" x="306" y="26" textAnchor="end">
        Edited file
      </text>
      <g className="reach-code">
        <text x="14" y="70">{edited.before[1].trim()}</text>
        <rect className="reach-added" x="1" y="83" width="318" height="54" />
        <text className="reach-added-text" x="14" y="105">{head} =</text>
        <text className="reach-added-text" x="30" y="127">{tail}</text>
        <rect className="reach-cover" x="12" y="86" width="306" height="48" />
        <text x="14" y="161">{edited.after.trim()}</text>
      </g>
      <Boxes boxes={narrowBoxes} height={60} />
    </svg>
  );
}

/** How long a new cycle stays empty, so that the soft return (0.3 s) shows. */
const WAIT_MS = 400;
/** From the start of one play to the next: about 4 s moving, then 6 s at rest. */
const PLAY_MS = 10_000;

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const motionAllowed = () =>
  "IntersectionObserver" in window && !window.matchMedia(REDUCED_MOTION).matches;

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

const pageShown = () => document.visibilityState !== "hidden";

/**
 * How far one edited line reaches, drawn from the recorded sample change. While
 * it is in view it plays, holds the finished drawing and starts again, until
 * the reader presses Pause. Without JavaScript, in print and with reduced
 * motion it is the finished drawing, with no button.
 */
export function ChangeReach() {
  const figure = useRef<HTMLElement>(null);
  const [stage, setStage] = useState<Stage>("still");
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false);
  const motion = useSyncExternalStore(subscribeMotion, motionAllowed, () => false);
  const shown = useSyncExternalStore(subscribeVisibility, pageShown, () => true);
  const looping = motion && inView && shown && !paused;

  useEffect(() => {
    const element = figure.current;
    if (!element || !motion) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // A batch can hold several records; the last is the current one.
        const entry = entries.at(-1);
        if (!entry) return;
        // In a short window the tall narrow drawing never shows 45% of itself,
        // so filling most of the window counts too.
        const visible =
          entry.intersectionRatio >= 0.45 ||
          entry.intersectionRect.height >= window.innerHeight * 0.6;
        setInView(visible);
      },
      { threshold: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45] },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      setInView(false);
    };
  }, [motion]);

  useEffect(() => {
    if (!looping) return;
    let timer: number;
    const cycle = () => {
      setStage("waiting");
      timer = window.setTimeout(() => {
        setStage("playing");
        timer = window.setTimeout(cycle, PLAY_MS);
      }, WAIT_MS);
    };
    timer = window.setTimeout(cycle, 0);
    return () => {
      window.clearTimeout(timer);
      // Never leave an empty drawing behind when the loop stops.
      setStage((current) => (current === "waiting" ? "still" : current));
    };
  }, [looping]);

  const toggle = () => {
    if (paused) {
      // The button is on screen, so play even if little of the drawing is.
      setInView(true);
    } else {
      setStage("still");
    }
    setPaused(!paused);
  };

  return (
    <figure
      className="reach-figure"
      data-motion={motion ? "on" : undefined}
      data-stage={motion ? stage : "still"}
      ref={figure}
    >
      <div className="reach-drawing" aria-hidden="true">
        <WideDrawing />
        <NarrowDrawing />
      </div>
      <figcaption className="reach-caption">
        <span>
          Drawn from the recorded sample change. <code>{callers[0].name}</code>,{" "}
          <code>{callers[1].name}</code> and {testCount} call the edited{" "}
          <code>{edited.name}</code>, and <code>{route}</code> goes through it.{" "}
          <code>{check}</code> also passed on this change; the record does not say which tests it
          ran.{" "}
          <Link href="/docs/change-review" className="inline-link">
            See the recorded run
          </Link>
        </span>
        <button
          type="button"
          className="reach-toggle"
          aria-label={paused ? "Play the drawing" : "Pause the drawing"}
          onClick={toggle}
        >
          {paused ? (
            <Play size={15} aria-hidden="true" />
          ) : (
            <Pause size={15} aria-hidden="true" />
          )}
          {paused ? "Play" : "Pause"}
        </button>
      </figcaption>
    </figure>
  );
}

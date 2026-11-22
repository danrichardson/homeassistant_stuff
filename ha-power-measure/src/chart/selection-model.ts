// Pure selection / zoom model. The chart component owns pixels and the DOM;
// this module owns the arithmetic and the gesture state machine so the
// behaviour is unit-testable. State is ALWAYS held as time (epoch ms), never
// as pixels, so it survives resize and zoom.

import type { TimeRange } from "../data/types";

export type Mode = "zoom" | "measure";

/** Plot rectangle in the chart's own pixel coordinate space (y-axis gutter excluded). */
export interface PlotGeometry {
  left: number;
  width: number;
}

/** Smallest drag that counts as a selection (a click must not measure anything). */
export const MIN_DRAG_PX = 5;
/** Smallest zoom window, so a stray tiny drag cannot zoom into nothing. */
export const MIN_ZOOM_SPAN_MS = 2 * 60_000;

export function pixelToTimeMs(x: number, geom: PlotGeometry, view: TimeRange): number {
  const clamped = Math.min(Math.max(x, geom.left), geom.left + geom.width);
  const fraction = geom.width > 0 ? (clamped - geom.left) / geom.width : 0;
  return Math.round(view.startMs + fraction * (view.endMs - view.startMs));
}

export function timeToPixel(timeMs: number, geom: PlotGeometry, view: TimeRange): number {
  const span = view.endMs - view.startMs;
  return geom.left + ((timeMs - view.startMs) / span) * geom.width;
}

/** Order two timestamps (so right-to-left drags equal left-to-right) as integer ms. */
export function normalizeSelection(aMs: number, bMs: number): TimeRange | null {
  const a = Math.round(aMs);
  const b = Math.round(bMs);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
  return a < b ? { startMs: a, endMs: b } : { startMs: b, endMs: a };
}

/** Convert a completed drag (two pixel x values) to a time selection, or null if too small. */
export function selectionFromDrag(
  x0: number,
  x1: number,
  geom: PlotGeometry,
  view: TimeRange,
  minPx: number = MIN_DRAG_PX,
): TimeRange | null {
  if (Math.abs(x1 - x0) < minPx) return null;
  return normalizeSelection(pixelToTimeMs(x0, geom, view), pixelToTimeMs(x1, geom, view));
}

/** Intersection with the visible view (for drawing). null if fully outside. */
export function clipToView(sel: TimeRange, view: TimeRange): TimeRange | null {
  const startMs = Math.max(sel.startMs, view.startMs);
  const endMs = Math.min(sel.endMs, view.endMs);
  return startMs < endMs ? { startMs, endMs } : null;
}

/** Grow a zoom target symmetrically to the minimum span, kept inside `bounds`. */
export function ensureMinSpan(
  range: TimeRange,
  bounds: TimeRange,
  minSpanMs: number = MIN_ZOOM_SPAN_MS,
): TimeRange {
  const span = range.endMs - range.startMs;
  if (span >= minSpanMs) return range;
  const mid = (range.startMs + range.endMs) / 2;
  let startMs = Math.round(mid - minSpanMs / 2);
  let endMs = startMs + minSpanMs;
  if (startMs < bounds.startMs) {
    startMs = bounds.startMs;
    endMs = startMs + minSpanMs;
  }
  if (endMs > bounds.endMs) {
    endMs = bounds.endMs;
    startMs = endMs - minSpanMs;
  }
  return { startMs: Math.max(startMs, bounds.startMs), endMs: Math.min(endMs, bounds.endMs) };
}

// --- gesture state machine -------------------------------------------------

export type Edge = "start" | "end";

/** What a drag is FOR. Decided once, when the pointer goes down. */
export type Intent = "measure" | "zoom" | "pan";

/** Grab distance (px) for a selection edge. */
export const EDGE_HIT_PX = 8;

/**
 * What a pointer press means. The toolbar `mode` is what the main button does; the
 * secondary (right) button does the OTHER one of measure / zoom, and the middle
 * button pans. Touch has no secondary button, so it only ever follows the toolbar.
 */
export function dragIntent(mode: Mode, pointerType: string, button: number): Intent | null {
  if (pointerType === "touch") return mode;
  if (button === 0) return mode;
  if (button === 2) return mode === "zoom" ? "measure" : "zoom";
  if (button === 1) return "pan";
  return null;
}

export type Gesture =
  | { kind: "idle" }
  // A rubber band. `add`: a measure drag that adds a range instead of replacing the selection.
  | { kind: "dragging"; pointerId: number; originX: number; latestX: number; intent: "measure" | "zoom"; add: boolean }
  // Dragging one edge of band `index`; the other edge stays put (in ms).
  | { kind: "resizing"; pointerId: number; index: number; edge: Edge; fixedMs: number; originX: number; latestX: number }
  // Sliding the whole of band `index` left or right; its length stays the same.
  | { kind: "moving"; pointerId: number; index: number; sel: TimeRange; originX: number; latestX: number }
  // Dragging the chart itself (middle button): the view follows the pointer.
  | { kind: "panning"; pointerId: number; originX: number; latestX: number };

export const IDLE: Gesture = { kind: "idle" };

export function beginDrag(
  pointerId: number,
  x: number,
  intent: "measure" | "zoom" = "measure",
  add = false,
): Gesture {
  return { kind: "dragging", pointerId, originX: x, latestX: x, intent, add };
}

export function beginPan(pointerId: number, x: number): Gesture {
  return { kind: "panning", pointerId, originX: x, latestX: x };
}

/**
 * Which visible edge of `sel` (if any) is within `tolPx` of pixel `x`. An edge
 * outside the current view cannot be grabbed. When both are close (a very
 * narrow band) the nearer one wins.
 */
export function hitEdge(
  x: number,
  sel: TimeRange | null,
  geom: PlotGeometry,
  view: TimeRange,
  tolPx: number = EDGE_HIT_PX,
): Edge | null {
  if (!sel) return null;
  return hitBandEdge(x, [sel], geom, view, tolPx)?.edge ?? null;
}

/** Like hitEdge, over several bands: which band, and which of its edges, is nearest to `x`. */
export function hitBandEdge(
  x: number,
  sels: readonly TimeRange[],
  geom: PlotGeometry,
  view: TimeRange,
  tolPx: number = EDGE_HIT_PX,
): { index: number; edge: Edge } | null {
  const visible = (t: number): boolean => t >= view.startMs && t <= view.endMs;
  let best: { index: number; edge: Edge } | null = null;
  let bestD = Infinity;
  sels.forEach((sel, index) => {
    const dStart = visible(sel.startMs) ? Math.abs(x - timeToPixel(sel.startMs, geom, view)) : Infinity;
    const dEnd = visible(sel.endMs) ? Math.abs(x - timeToPixel(sel.endMs, geom, view)) : Infinity;
    const d = Math.min(dStart, dEnd);
    if (d < bestD) {
      bestD = d;
      best = { index, edge: dStart <= dEnd ? "start" : "end" };
    }
  });
  return bestD <= tolPx ? best : null;
}

/** The slide handle: size in px, and its distance below the top of the plot. */
export const HANDLE = { w: 30, h: 14, top: 6 };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where the slide handle sits: top centre of the band. null when the band is not
 * wholly inside the view (it cannot be slid sensibly) or is too narrow to fit it.
 */
export function moveHandleRect(
  sel: TimeRange | null,
  geom: PlotGeometry,
  view: TimeRange,
  plotTop: number,
): Rect | null {
  if (!sel || sel.startMs < view.startMs || sel.endMs > view.endMs) return null;
  const x0 = timeToPixel(sel.startMs, geom, view);
  const x1 = timeToPixel(sel.endMs, geom, view);
  if (x1 - x0 < HANDLE.w + 20) return null;
  return { x: (x0 + x1) / 2 - HANDLE.w / 2, y: plotTop + HANDLE.top, w: HANDLE.w, h: HANDLE.h };
}

export function hitRect(x: number, y: number, r: Rect | null, pad = 4): boolean {
  return r !== null && x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
}

/** `sel` slid by `dxPx` pixels, keeping its length and staying inside the view. */
export function shiftedSelection(sel: TimeRange, dxPx: number, geom: PlotGeometry, view: TimeRange): TimeRange {
  const length = sel.endMs - sel.startMs;
  if (length >= view.endMs - view.startMs) return sel;
  const dx = Math.round((dxPx * (view.endMs - view.startMs)) / geom.width);
  let startMs = sel.startMs + dx;
  if (startMs < view.startMs) startMs = view.startMs;
  if (startMs + length > view.endMs) startMs = view.endMs - length;
  return { startMs, endMs: startMs + length };
}

export function beginMove(pointerId: number, sel: TimeRange, x: number, index = 0): Gesture {
  return { kind: "moving", pointerId, index, sel, originX: x, latestX: x };
}

/** Start dragging one edge of an existing selection. */
export function beginResize(pointerId: number, edge: Edge, sel: TimeRange, x: number, index = 0): Gesture {
  return {
    kind: "resizing",
    pointerId,
    index,
    edge,
    fixedMs: edge === "start" ? sel.endMs : sel.startMs,
    originX: x,
    latestX: x,
  };
}

/** Moves only update the overlay; they never trigger a calculation. */
export function moveDrag(g: Gesture, pointerId: number, x: number): Gesture {
  if (g.kind === "idle" || g.pointerId !== pointerId) return g;
  return { ...g, latestX: x };
}

/**
 * What a finished gesture asks for:
 *  - "new":  a measure drag made a range (`add`: keep the others; otherwise it replaces them)
 *  - "edit": band `index` was resized or slid to `selection`
 *  - "zoom": zoom the view to `selection`
 *  - "pan":  shift the view by `panMs`
 *  - "back": a zoom-button click with no zone dragged: go back one zoom level
 *  - "none": nothing (a click, a drag too small to count)
 */
export interface DragEnd {
  gesture: Gesture; // back to idle, except for a stray pointer (then unchanged)
  selection: TimeRange | null; // null: nothing to apply
  kind: "none" | "new" | "edit" | "zoom" | "pan" | "back";
  index: number;
  add: boolean;
  panMs: number;
}

const NOTHING = { selection: null, kind: "none" as const, index: 0, add: false, panMs: 0 };

export function endDrag(
  g: Gesture,
  pointerId: number,
  x: number,
  geom: PlotGeometry,
  view: TimeRange,
): DragEnd {
  if (g.kind === "idle" || g.pointerId !== pointerId) return { gesture: g, ...NOTHING };
  if (g.kind === "moving") {
    if (Math.abs(x - g.originX) < 2) return { gesture: IDLE, ...NOTHING }; // a click on the handle changes nothing
    return { gesture: IDLE, ...NOTHING, kind: "edit", index: g.index, selection: shiftedSelection(g.sel, x - g.originX, geom, view) };
  }
  if (g.kind === "resizing") {
    // A click on an edge (no real movement) must not nudge it by a pixel's worth of time.
    if (Math.abs(x - g.originX) < 2) return { gesture: IDLE, ...NOTHING };
    const selection = normalizeSelection(g.fixedMs, pixelToTimeMs(x, geom, view));
    return { gesture: IDLE, ...NOTHING, kind: selection ? "edit" : "none", index: g.index, selection };
  }
  if (g.kind === "panning") {
    return { gesture: IDLE, ...NOTHING, kind: "pan", panMs: panShiftMs(x - g.originX, geom, view) };
  }
  const selection = selectionFromDrag(g.originX, x, geom, view);
  // A zoom press that never became a zone (a plain right-click in Measure mode) means "zoom back out".
  if (!selection) return { gesture: IDLE, ...NOTHING, kind: g.intent === "zoom" ? "back" : "none" };
  return { gesture: IDLE, ...NOTHING, kind: g.intent === "zoom" ? "zoom" : "new", add: g.add, selection };
}

/** pointercancel / disconnect: drop the transient gesture, commit nothing. */
export function cancelDrag(g: Gesture, pointerId?: number): Gesture {
  if (g.kind === "idle") return g;
  if (pointerId !== undefined && g.pointerId !== pointerId) return g;
  return IDLE;
}

/** The live rubber-band as a time range (for drawing while dragging). */
export function liveBand(g: Gesture, geom: PlotGeometry, view: TimeRange): TimeRange | null {
  if (g.kind === "moving") return shiftedSelection(g.sel, g.latestX - g.originX, geom, view);
  if (g.kind === "resizing") {
    return normalizeSelection(g.fixedMs, pixelToTimeMs(g.latestX, geom, view));
  }
  if (g.kind !== "dragging" || Math.abs(g.latestX - g.originX) < 1) return null;
  return normalizeSelection(
    pixelToTimeMs(g.originX, geom, view),
    pixelToTimeMs(g.latestX, geom, view),
  );
}

// --- several ranges --------------------------------------------------------

/**
 * Sort ranges and merge any that overlap or touch, so no instant of time is ever
 * counted twice. Invalid (empty / reversed / non-finite) ranges are dropped.
 */
export function mergeRanges(ranges: readonly TimeRange[]): TimeRange[] {
  const sorted = ranges
    .filter((r) => Number.isFinite(r.startMs) && Number.isFinite(r.endMs) && r.startMs < r.endMs)
    .map((r) => ({ startMs: r.startMs, endMs: r.endMs }))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const out: TimeRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.startMs <= last.endMs) last.endMs = Math.max(last.endMs, r.endMs);
    else out.push(r);
  }
  return out;
}

/** The selection after a finished measure / edit gesture. Zoom and pan do not touch it. */
export function applyDragToRanges(ranges: readonly TimeRange[], end: DragEnd): TimeRange[] {
  if (!end.selection) return [...ranges];
  if (end.kind === "new") return end.add ? mergeRanges([...ranges, end.selection]) : [end.selection];
  if (end.kind === "edit") {
    const next = ranges.map((r, i) => (i === end.index ? end.selection! : r));
    return mergeRanges(next);
  }
  return [...ranges];
}

export function removeRange(ranges: readonly TimeRange[], index: number): TimeRange[] {
  return ranges.filter((_, i) => i !== index);
}

/** The bands as drawn right now: band `index` replaced by its live (being-adjusted) version. */
export function displayBands(
  ranges: readonly TimeRange[],
  g: Gesture,
  geom: PlotGeometry,
  view: TimeRange,
): TimeRange[] {
  if (g.kind === "resizing" || g.kind === "moving") {
    const live = liveBand(g, geom, view);
    return live ? ranges.map((r, i) => (i === g.index ? live : r)) : [...ranges];
  }
  return [...ranges];
}

// --- panning and wheel zoom -----------------------------------------------

/** Milliseconds the view moves when the chart is dragged `dxPx` pixels to the right (it moves back in time). */
export function panShiftMs(dxPx: number, geom: PlotGeometry, view: TimeRange): number {
  if (!(geom.width > 0)) return 0;
  return Math.round((-dxPx * (view.endMs - view.startMs)) / geom.width) || 0; // never -0
}

/** `view` moved by `deltaMs`, keeping its length and staying inside `bounds`. */
export function shiftView(view: TimeRange, deltaMs: number, bounds: TimeRange): TimeRange {
  const length = view.endMs - view.startMs;
  if (length >= bounds.endMs - bounds.startMs) return { ...bounds };
  let startMs = view.startMs + deltaMs;
  if (startMs < bounds.startMs) startMs = bounds.startMs;
  if (startMs + length > bounds.endMs) startMs = bounds.endMs - length;
  return { startMs, endMs: startMs + length };
}

/**
 * Zoom about the instant under the pointer: `factor` < 1 zooms in, > 1 out. The instant at
 * `focusMs` stays under the pointer. Never smaller than the minimum span, never outside `bounds`.
 */
export function zoomAbout(view: TimeRange, bounds: TimeRange, focusMs: number, factor: number): TimeRange {
  const boundsSpan = bounds.endMs - bounds.startMs;
  const span = view.endMs - view.startMs;
  const next = Math.min(boundsSpan, Math.max(MIN_ZOOM_SPAN_MS, span * factor));
  if (next >= boundsSpan) return { ...bounds };
  const fraction = span > 0 ? Math.min(1, Math.max(0, (focusMs - view.startMs) / span)) : 0.5;
  const startMs = Math.round(focusMs - fraction * next);
  return shiftView({ startMs, endMs: startMs + Math.round(next) }, 0, bounds);
}

// --- zoom history and revealing a range -------------------------------------

export function sameRange(a: TimeRange | null, b: TimeRange | null): boolean {
  return a !== null && b !== null && a.startMs === b.startMs && a.endMs === b.endMs;
}

/** Most previous zoom levels remembered. */
export const MAX_VIEW_HISTORY = 24;

/** The zoom history after zooming in from `from`: the level to come back to is added on top. */
export function pushView(history: readonly TimeRange[], from: TimeRange, bounds: TimeRange): TimeRange[] {
  if (sameRange(from, bounds)) return [...history]; // the full window needs no entry: it is where "back" ends
  const last = history[history.length - 1];
  const next = last && sameRange(last, from) ? [...history] : [...history, { ...from }];
  return next.slice(-MAX_VIEW_HISTORY);
}

/**
 * One step back out: the most recent earlier zoom level that differs from `current`, or the whole
 * window when there is none. Returns the new view and what is left of the history.
 */
export function popView(
  history: readonly TimeRange[],
  current: TimeRange,
  bounds: TimeRange,
): { view: TimeRange; history: TimeRange[] } {
  const rest = [...history];
  while (rest.length > 0) {
    const prev = rest.pop()!;
    if (!sameRange(prev, current) && !sameRange(prev, bounds)) return { view: prev, history: rest };
  }
  return { view: { ...bounds }, history: [] };
}

/** `range` limited to `bounds`; null when nothing of it is left. */
export function clampRange(range: TimeRange, bounds: TimeRange): TimeRange | null {
  const startMs = Math.max(range.startMs, bounds.startMs);
  const endMs = Math.min(range.endMs, bounds.endMs);
  return startMs < endMs ? { startMs, endMs } : null;
}

/**
 * The view that shows all of `range` (already inside `bounds`), changing `view` as little as it
 * must: unchanged when the range is already visible; slid sideways when the range fits the current
 * window length; widened (zoomed out) when the range is longer than the window. A small margin keeps
 * the edge grips off the chart's border.
 */
export function revealRange(view: TimeRange, range: TimeRange, bounds: TimeRange, marginFraction = 0.04): TimeRange {
  if (range.startMs >= view.startMs && range.endMs <= view.endMs) return view;
  const length = range.endMs - range.startMs;
  const margin = Math.round(length * marginFraction);
  const span = view.endMs - view.startMs;
  const needed = length + 2 * margin;
  if (needed >= span) {
    return {
      startMs: Math.max(bounds.startMs, range.startMs - margin),
      endMs: Math.min(bounds.endMs, range.endMs + margin),
    };
  }
  const startMs = range.startMs < view.startMs ? range.startMs - margin : range.endMs + margin - span;
  return shiftView({ startMs, endMs: startMs + span }, 0, bounds);
}

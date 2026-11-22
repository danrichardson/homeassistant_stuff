import { describe, expect, it } from "vitest";
import {
  beginDrag,
  cancelDrag,
  clipToView,
  endDrag,
  ensureMinSpan,
  IDLE,
  liveBand,
  moveDrag,
  normalizeSelection,
  pixelToTimeMs,
  selectionFromDrag,
  timeToPixel,
} from "../../src/chart/selection-model";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 10, 19, 10, 0);
const view = { startMs: T0, endMs: T0 + 24 * HOUR };
// plot starts after a 48 px y-axis gutter, 960 px wide => 1 px = 90 s
const geom = { left: 48, width: 960 };

describe("pixel <-> time", () => {
  it("maps plot edges to view edges and excludes the y-axis gutter", () => {
    expect(pixelToTimeMs(48, geom, view)).toBe(view.startMs);
    expect(pixelToTimeMs(1008, geom, view)).toBe(view.endMs);
    expect(pixelToTimeMs(0, geom, view)).toBe(view.startMs); // gutter clamps to the start
    expect(pixelToTimeMs(5000, geom, view)).toBe(view.endMs);
  });

  it("round trips", () => {
    const x = 400;
    expect(timeToPixel(pixelToTimeMs(x, geom, view), geom, view)).toBeCloseTo(x, 1);
  });

  it("respects a zoomed view", () => {
    const zoomed = { startMs: T0 + 3 * HOUR, endMs: T0 + 4 * HOUR };
    expect(pixelToTimeMs(48 + 480, geom, zoomed)).toBe(T0 + 3.5 * HOUR);
  });

  it("always yields integer milliseconds", () => {
    expect(Number.isInteger(pixelToTimeMs(123.456, geom, view))).toBe(true);
  });
});

describe("selection normalization", () => {
  it("reversed drag B->A equals A->B", () => {
    const fwd = selectionFromDrag(200, 600, geom, view);
    const rev = selectionFromDrag(600, 200, geom, view);
    expect(fwd).not.toBeNull();
    expect(rev).toEqual(fwd);
    expect(fwd!.startMs).toBeLessThan(fwd!.endMs);
  });

  it("a click or tiny drag selects nothing", () => {
    expect(selectionFromDrag(300, 300, geom, view)).toBeNull();
    expect(selectionFromDrag(300, 303, geom, view)).toBeNull();
    expect(selectionFromDrag(300, 306, geom, view)).not.toBeNull();
  });

  it("a drag that leaves the plot is clamped to the plot, not extrapolated", () => {
    const sel = selectionFromDrag(900, 9999, geom, view)!;
    expect(sel.endMs).toBe(view.endMs);
  });

  it("identical timestamps are not a selection", () => {
    expect(normalizeSelection(5, 5)).toBeNull();
    expect(normalizeSelection(Number.NaN, 5)).toBeNull();
  });

  it("clips a selection to the visible view, and drops one fully outside", () => {
    const sel = { startMs: T0 + 1 * HOUR, endMs: T0 + 5 * HOUR };
    expect(clipToView(sel, { startMs: T0 + 2 * HOUR, endMs: T0 + 3 * HOUR })).toEqual({
      startMs: T0 + 2 * HOUR,
      endMs: T0 + 3 * HOUR,
    });
    expect(clipToView(sel, { startMs: T0 + 6 * HOUR, endMs: T0 + 7 * HOUR })).toBeNull();
    expect(clipToView(sel, { startMs: T0 + 5 * HOUR, endMs: T0 + 6 * HOUR })).toBeNull(); // touching only
  });

  it("grows a tiny zoom target to the minimum span inside the bounds", () => {
    const tiny = { startMs: T0, endMs: T0 + 1000 };
    const grown = ensureMinSpan(tiny, view);
    expect(grown.endMs - grown.startMs).toBe(2 * 60_000);
    expect(grown.startMs).toBeGreaterThanOrEqual(view.startMs);
    const atEnd = ensureMinSpan({ startMs: view.endMs - 500, endMs: view.endMs }, view);
    expect(atEnd.endMs).toBeLessThanOrEqual(view.endMs);
    expect(atEnd.endMs - atEnd.startMs).toBe(2 * 60_000);
  });
});

describe("gesture state machine", () => {
  it("down -> move -> up produces a single selection and returns to idle", () => {
    let g = beginDrag(1, 200);
    g = moveDrag(g, 1, 400);
    g = moveDrag(g, 1, 600);
    expect(liveBand(g, geom, view)).not.toBeNull();
    const end = endDrag(g, 1, 600, geom, view);
    expect(end.gesture).toEqual(IDLE);
    expect(end.selection).toEqual(selectionFromDrag(200, 600, geom, view));
  });

  it("ignores events from a different pointer", () => {
    const g = beginDrag(1, 200);
    expect(moveDrag(g, 2, 500)).toBe(g);
    expect(endDrag(g, 2, 500, geom, view).selection).toBeNull();
    expect(endDrag(g, 2, 500, geom, view).gesture).toBe(g);
  });

  it("pointercancel commits nothing", () => {
    const g = moveDrag(beginDrag(7, 100), 7, 500);
    expect(cancelDrag(g, 7)).toEqual(IDLE);
    expect(cancelDrag(g)).toEqual(IDLE);
    expect(cancelDrag(g, 8)).toBe(g);
    expect(liveBand(cancelDrag(g), geom, view)).toBeNull();
  });

  it("moves while idle are no-ops", () => {
    expect(moveDrag(IDLE, 1, 5)).toBe(IDLE);
    expect(endDrag(IDLE, 1, 5, geom, view).selection).toBeNull();
  });

  it("the live band is stored as time, so it reprojects after a resize", () => {
    const g = moveDrag(beginDrag(1, 148), 1, 548);
    const band = liveBand(g, geom, view)!;
    const wider = { left: 48, width: 1920 };
    // same time range lands at doubled pixel offsets in a wider plot
    expect(timeToPixel(band.startMs, wider, view) - 48).toBeCloseTo(
      (timeToPixel(band.startMs, geom, view) - 48) * 2,
      3,
    );
  });
});

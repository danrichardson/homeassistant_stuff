import { describe, expect, it } from "vitest";
import {
  applyDragToRanges,
  beginDrag,
  beginMove,
  beginPan,
  beginResize,
  displayBands,
  dragIntent,
  endDrag,
  hitBandEdge,
  mergeRanges,
  moveDrag,
  panShiftMs,
  removeRange,
  shiftView,
  timeToPixel,
  zoomAbout,
  MIN_ZOOM_SPAN_MS,
} from "../../src/chart/selection-model";

const HOUR = 3_600_000;
const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 19, 10, 0);
const view = { startMs: T0, endMs: T0 + 24 * HOUR };
const geom = { left: 48, width: 960 }; // 1 px = 90 s
const at = (h: number) => ({ startMs: T0 + h * HOUR, endMs: T0 + (h + 1) * HOUR });

describe("what a pointer press means", () => {
  it("the main button follows the toolbar mode; the right button does the other one", () => {
    expect(dragIntent("measure", "mouse", 0)).toBe("measure");
    expect(dragIntent("measure", "mouse", 2)).toBe("zoom");
    expect(dragIntent("zoom", "mouse", 0)).toBe("zoom");
    expect(dragIntent("zoom", "mouse", 2)).toBe("measure");
  });

  it("the middle button pans, other buttons do nothing", () => {
    expect(dragIntent("measure", "mouse", 1)).toBe("pan");
    expect(dragIntent("zoom", "mouse", 1)).toBe("pan");
    expect(dragIntent("measure", "mouse", 3)).toBeNull();
    expect(dragIntent("measure", "mouse", 4)).toBeNull();
  });

  it("touch has no secondary buttons: it only follows the toolbar mode", () => {
    expect(dragIntent("measure", "touch", 0)).toBe("measure");
    expect(dragIntent("zoom", "touch", 0)).toBe("zoom");
    expect(dragIntent("measure", "touch", 2)).toBe("measure");
  });

  it("a pen behaves like a mouse", () => {
    expect(dragIntent("measure", "pen", 2)).toBe("zoom");
  });
});

describe("merging ranges", () => {
  it("sorts, and merges overlapping and touching ranges so no time is counted twice", () => {
    const merged = mergeRanges([at(5), { startMs: T0 + 5.5 * HOUR, endMs: T0 + 7 * HOUR }, at(1), at(7)]);
    expect(merged).toEqual([at(1), { startMs: T0 + 5 * HOUR, endMs: T0 + 8 * HOUR }]);
  });

  it("drops empty, reversed and non-finite ranges, and does not mutate its input", () => {
    const input = [{ startMs: 5, endMs: 5 }, { startMs: 9, endMs: 3 }, { startMs: Number.NaN, endMs: 4 }, at(2)];
    const copy = JSON.parse(JSON.stringify(input));
    expect(mergeRanges(input)).toEqual([at(2)]);
    expect(JSON.parse(JSON.stringify(input))).toEqual(copy);
    expect(mergeRanges([])).toEqual([]);
  });

  it("a range fully inside another disappears into it", () => {
    expect(mergeRanges([{ startMs: T0, endMs: T0 + 5 * HOUR }, at(2)])).toEqual([{ startMs: T0, endMs: T0 + 5 * HOUR }]);
  });
});

describe("finishing a gesture", () => {
  const drag = (x0: number, x1: number, intent: "measure" | "zoom", add: boolean) =>
    endDrag(moveDrag(beginDrag(1, x0, intent, add), 1, x1), 1, x1, geom, view);

  it("a plain measure drag replaces the selection", () => {
    const end = drag(200, 400, "measure", false);
    expect(end.kind).toBe("new");
    expect(applyDragToRanges([at(1), at(3)], end)).toEqual([end.selection]);
  });

  it("an add drag keeps the other ranges (sorted, merged)", () => {
    const end = drag(500, 600, "measure", true);
    const out = applyDragToRanges([at(1), at(20)], end);
    expect(out).toHaveLength(3);
    expect(out.map((r) => r.startMs)).toEqual([...out.map((r) => r.startMs)].sort((a, b) => a - b));
    expect(out).toContainEqual(end.selection);
  });

  it("an add drag across an existing range merges into one", () => {
    const x = timeToPixel(at(5).startMs, geom, view);
    const end = drag(x - 20, x + 30, "measure", true);
    const out = applyDragToRanges([at(5)], end);
    expect(out).toHaveLength(1);
    expect(out[0]!.startMs).toBeLessThan(at(5).startMs);
    expect(out[0]!.endMs).toBeGreaterThanOrEqual(at(5).endMs);
  });

  it("a zoom drag asks for a zoom and never touches the selection", () => {
    const end = drag(200, 400, "zoom", false);
    expect(end.kind).toBe("zoom");
    expect(applyDragToRanges([at(2)], end)).toEqual([at(2)]);
  });

  it("a click (too small a drag) asks for nothing", () => {
    const end = drag(300, 302, "measure", false);
    expect(end.kind).toBe("none");
    expect(end.selection).toBeNull();
    expect(applyDragToRanges([at(2)], end)).toEqual([at(2)]);
  });

  it("resizing or sliding edits only the band that was grabbed", () => {
    const a = at(2);
    const b = at(8);
    const xEnd = timeToPixel(b.endMs, geom, view);
    const resized = endDrag(moveDrag(beginResize(1, "end", b, xEnd, 1), 1, xEnd + 30), 1, xEnd + 30, geom, view);
    expect(resized.kind).toBe("edit");
    expect(resized.index).toBe(1);
    const out = applyDragToRanges([a, b], resized);
    expect(out[0]).toEqual(a);
    expect(out[1]!.startMs).toBe(b.startMs);
    expect(out[1]!.endMs).toBeGreaterThan(b.endMs);

    const mid = (timeToPixel(a.startMs, geom, view) + timeToPixel(a.endMs, geom, view)) / 2;
    const slid = endDrag(moveDrag(beginMove(1, a, mid, 0), 1, mid + 50), 1, mid + 50, geom, view);
    const out2 = applyDragToRanges([a, b], slid);
    expect(out2[0]!.startMs).toBeGreaterThan(a.startMs);
    expect(out2[0]!.endMs - out2[0]!.startMs).toBe(HOUR);
    expect(out2[1]).toEqual(b);
  });

  it("sliding a band onto another merges them", () => {
    const a = at(2);
    const b = at(3.5);
    const mid = (timeToPixel(a.startMs, geom, view) + timeToPixel(a.endMs, geom, view)) / 2;
    const dx = timeToPixel(T0 + 3 * HOUR, geom, view) - timeToPixel(T0 + 2 * HOUR, geom, view); // slide one hour right
    const slid = endDrag(moveDrag(beginMove(1, a, mid, 0), 1, mid + dx), 1, mid + dx, geom, view);
    expect(applyDragToRanges([a, b], slid)).toHaveLength(1);
  });

  it("removeRange drops one band by index", () => {
    expect(removeRange([at(1), at(3), at(5)], 1)).toEqual([at(1), at(5)]);
    expect(removeRange([at(1)], 0)).toEqual([]);
  });
});

describe("drawing several bands", () => {
  it("shows the adjusted band live in place of its committed version, others untouched", () => {
    const a = at(2);
    const b = at(8);
    const xEnd = timeToPixel(b.endMs, geom, view);
    const g = moveDrag(beginResize(1, "end", b, xEnd, 1), 1, xEnd + 40);
    const shown = displayBands([a, b], g, geom, view);
    expect(shown[0]).toEqual(a);
    expect(shown[1]!.endMs).toBeGreaterThan(b.endMs);
    expect(displayBands([a, b], beginDrag(1, 10), geom, view)).toEqual([a, b]);
  });

  it("picks the nearest edge across all bands, with the band index", () => {
    const a = at(2);
    const b = at(8);
    const xb = timeToPixel(b.startMs, geom, view);
    expect(hitBandEdge(xb + 2, [a, b], geom, view)).toEqual({ index: 1, edge: "start" });
    expect(hitBandEdge(timeToPixel(a.endMs, geom, view) - 3, [a, b], geom, view)).toEqual({ index: 0, edge: "end" });
    expect(hitBandEdge((timeToPixel(a.endMs, geom, view) + xb) / 2, [a, b], geom, view)).toBeNull();
    expect(hitBandEdge(100, [], geom, view)).toBeNull();
  });
});

describe("pan and wheel zoom", () => {
  const zoomed = { startMs: T0 + 6 * HOUR, endMs: T0 + 8 * HOUR };

  it("dragging the chart right moves the window back in time, by the exact amount", () => {
    expect(panShiftMs(100, geom, zoomed)).toBe(-Math.round((100 * 2 * HOUR) / geom.width));
    expect(panShiftMs(-100, geom, zoomed)).toBe(Math.round((100 * 2 * HOUR) / geom.width));
    expect(panShiftMs(0, geom, zoomed)).toBe(0);
  });

  it("a pan gesture reports its shift when released", () => {
    const g = moveDrag(beginPan(1, 400), 1, 340);
    const end = endDrag(g, 1, 340, geom, zoomed);
    expect(end.kind).toBe("pan");
    expect(end.panMs).toBe(panShiftMs(-60, geom, zoomed));
    expect(end.panMs).toBeGreaterThan(0);
  });

  it("shiftView keeps the length and stops at the bounds", () => {
    expect(shiftView(zoomed, 10 * MIN, view)).toEqual({ startMs: zoomed.startMs + 10 * MIN, endMs: zoomed.endMs + 10 * MIN });
    expect(shiftView(zoomed, -99 * HOUR, view)).toEqual({ startMs: view.startMs, endMs: view.startMs + 2 * HOUR });
    expect(shiftView(zoomed, 99 * HOUR, view)).toEqual({ startMs: view.endMs - 2 * HOUR, endMs: view.endMs });
    expect(shiftView(view, 5 * HOUR, view)).toEqual(view); // nothing to pan when not zoomed
  });

  it("zooming in keeps the instant under the pointer where it was", () => {
    const focus = zoomed.startMs + 0.25 * (zoomed.endMs - zoomed.startMs);
    const next = zoomAbout(zoomed, view, focus, 0.5);
    expect(next.endMs - next.startMs).toBe(HOUR);
    expect((focus - next.startMs) / (next.endMs - next.startMs)).toBeCloseTo(0.25, 3);
  });

  it("zooming out past the whole window gives the whole window; zooming in stops at the minimum span", () => {
    expect(zoomAbout(zoomed, view, zoomed.startMs + HOUR, 100)).toEqual(view);
    const tiny = zoomAbout(zoomed, view, zoomed.startMs + HOUR, 1e-9);
    expect(tiny.endMs - tiny.startMs).toBe(MIN_ZOOM_SPAN_MS);
  });

  it("zooming near an edge stays inside the bounds", () => {
    const next = zoomAbout({ startMs: view.startMs, endMs: view.startMs + 3 * HOUR }, view, view.startMs, 2);
    expect(next.startMs).toBeGreaterThanOrEqual(view.startMs);
    expect(next.endMs - next.startMs).toBe(6 * HOUR);
  });
});

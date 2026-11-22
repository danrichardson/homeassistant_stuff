import { describe, expect, it } from "vitest";
import type { ChartPoint } from "../../src/chart/scales";
import {
  beginDrag,
  beginMove,
  beginResize,
  cancelDrag,
  endDrag,
  hitEdge,
  hitRect,
  IDLE,
  liveBand,
  moveDrag,
  moveHandleRect,
  pixelToTimeMs,
  shiftedSelection,
  timeToPixel,
} from "../../src/chart/selection-model";
import { heldBucketPoints } from "../../src/data/series";
import type { ValueState } from "../../src/data/types";

const HOUR = 3_600_000;
const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 19, 10, 0);
const view = { startMs: T0, endMs: T0 + 24 * HOUR };
const geom = { left: 48, width: 960 }; // 1 px = 90 s
const sel = { startMs: T0 + 10 * HOUR, endMs: T0 + 11 * HOUR };
const xStart = timeToPixel(sel.startMs, geom, view);
const xEnd = timeToPixel(sel.endMs, geom, view);

describe("grabbing selection edges", () => {
  it("hits the nearest visible edge within the tolerance and ignores everything else", () => {
    expect(hitEdge(xStart + 3, sel, geom, view)).toBe("start");
    expect(hitEdge(xEnd - 4, sel, geom, view)).toBe("end");
    expect(hitEdge(xStart - 8, sel, geom, view)).toBe("start");
    expect(hitEdge(xStart + 20, sel, geom, view)).toBeNull();
    expect(hitEdge((xStart + xEnd) / 2, sel, geom, view)).toBeNull();
    expect(hitEdge(xStart, null, geom, view)).toBeNull();
  });

  it("a very narrow band picks the nearer edge", () => {
    const narrow = { startMs: sel.startMs, endMs: sel.startMs + 6 * 90_000 }; // 6 px wide
    const a = timeToPixel(narrow.startMs, geom, view);
    const b = timeToPixel(narrow.endMs, geom, view);
    expect(hitEdge(a + 1, narrow, geom, view)).toBe("start");
    expect(hitEdge(b - 1, narrow, geom, view)).toBe("end");
  });

  it("an edge outside the visible view cannot be grabbed", () => {
    const zoomed = { startMs: sel.startMs + 5 * MIN, endMs: sel.endMs + HOUR }; // start edge scrolled out
    expect(hitEdge(geom.left, sel, geom, zoomed)).toBeNull();
    expect(hitEdge(timeToPixel(sel.endMs, geom, zoomed), sel, geom, zoomed)).toBe("end");
  });

  it("the touch tolerance can be wider", () => {
    expect(hitEdge(xStart + 12, sel, geom, view, 14)).toBe("start");
    expect(hitEdge(xStart + 12, sel, geom, view, 8)).toBeNull();
  });
});

describe("resizing a selection", () => {
  it("moving the end edge keeps the start fixed, in milliseconds", () => {
    let g = beginResize(1, "end", sel, xEnd);
    g = moveDrag(g, 1, xEnd + 40);
    const live = liveBand(g, geom, view)!;
    expect(live.startMs).toBe(sel.startMs);
    expect(live.endMs).toBe(pixelToTimeMs(xEnd + 40, geom, view));
    const done = endDrag(g, 1, xEnd + 40, geom, view);
    expect(done.gesture).toEqual(IDLE);
    expect(done.selection).toEqual(live);
  });

  it("moving the start edge keeps the end fixed", () => {
    const g = moveDrag(beginResize(1, "start", sel, xStart), 1, xStart - 30);
    const done = endDrag(g, 1, xStart - 30, geom, view);
    expect(done.selection!.endMs).toBe(sel.endMs);
    expect(done.selection!.startMs).toBeLessThan(sel.startMs);
  });

  it("dragging an edge past the other edge flips the range instead of inverting it", () => {
    const g = moveDrag(beginResize(1, "end", sel, xEnd), 1, xStart - 50);
    const done = endDrag(g, 1, xStart - 50, geom, view);
    expect(done.selection!.startMs).toBeLessThan(done.selection!.endMs);
    expect(done.selection!.endMs).toBe(sel.startMs);
  });

  it("a click on an edge without moving changes nothing", () => {
    const g = beginResize(1, "end", sel, xEnd);
    expect(endDrag(g, 1, xEnd + 1, geom, view).selection).toBeNull();
    expect(endDrag(g, 1, xEnd, geom, view).selection).toBeNull();
  });

  it("is clamped to the plot, and cancelled by pointercancel", () => {
    const far = endDrag(beginResize(1, "end", sel, xEnd), 1, 99999, geom, view);
    expect(far.selection!.endMs).toBe(view.endMs);
    const g = moveDrag(beginResize(7, "end", sel, xEnd), 7, xEnd + 50);
    expect(cancelDrag(g, 7)).toEqual(IDLE);
    expect(cancelDrag(g, 8)).toBe(g);
  });

  it("ignores another pointer, and a plain drag still works", () => {
    const g = beginResize(1, "end", sel, xEnd);
    expect(moveDrag(g, 2, 5)).toBe(g);
    expect(endDrag(g, 2, xEnd + 40, geom, view).selection).toBeNull();
    const fresh = endDrag(moveDrag(beginDrag(3, 200), 3, 400), 3, 400, geom, view);
    expect(fresh.selection).not.toBeNull();
  });
});

describe("sliding the whole band", () => {
  const plotTop = 26;
  const wide = { startMs: T0 + 10 * HOUR, endMs: T0 + 13 * HOUR }; // 120 px: room for the handle
  const wideStart = timeToPixel(wide.startMs, geom, view);
  const wideEnd = timeToPixel(wide.endMs, geom, view);

  it("puts a handle at the top centre of the band, and none when it cannot be slid", () => {
    const r = moveHandleRect(wide, geom, view, plotTop)!;
    expect(r.x + r.w / 2).toBeCloseTo((wideStart + wideEnd) / 2, 6);
    expect(moveHandleRect(sel, geom, view, plotTop)).toBeNull(); // one hour is only 40 px wide here
    expect(r.y).toBeGreaterThan(plotTop);
    expect(moveHandleRect(null, geom, view, plotTop)).toBeNull();
    // narrower than the handle: nothing to grab
    expect(moveHandleRect({ startMs: sel.startMs, endMs: sel.startMs + 5 * 90_000 }, geom, view, plotTop)).toBeNull();
    // partly scrolled out of the view
    expect(moveHandleRect(wide, geom, { startMs: wide.startMs + MIN, endMs: wide.endMs + HOUR }, plotTop)).toBeNull();
  });

  it("hit-tests the handle with a little padding", () => {
    const r = moveHandleRect(wide, geom, view, plotTop)!;
    expect(hitRect(r.x + 3, r.y + 3, r)).toBe(true);
    expect(hitRect(r.x - 3, r.y + 3, r)).toBe(true); // inside the 4 px pad
    expect(hitRect(r.x - 9, r.y + 3, r)).toBe(false);
    expect(hitRect(r.x + 3, r.y + 40, r)).toBe(false);
    expect(hitRect(1, 1, null)).toBe(false);
  });

  it("slides by pixels and keeps the length exactly", () => {
    const moved = shiftedSelection(sel, 100, geom, view);
    expect(moved.endMs - moved.startMs).toBe(sel.endMs - sel.startMs);
    expect(moved.startMs).toBe(sel.startMs + Math.round((100 * (view.endMs - view.startMs)) / geom.width));
  });

  it("stops at the edges of the view instead of squashing or leaving it", () => {
    const left = shiftedSelection(sel, -99999, geom, view);
    expect(left.startMs).toBe(view.startMs);
    expect(left.endMs - left.startMs).toBe(HOUR);
    const right = shiftedSelection(sel, 99999, geom, view);
    expect(right.endMs).toBe(view.endMs);
    expect(right.endMs - right.startMs).toBe(HOUR);
  });

  it("drag gesture: live band follows, release returns the slid range, click changes nothing", () => {
    const mid = (xStart + xEnd) / 2;
    let g = beginMove(1, sel, mid);
    g = moveDrag(g, 1, mid + 60);
    const live = liveBand(g, geom, view)!;
    expect(live.endMs - live.startMs).toBe(HOUR);
    expect(live.startMs).toBeGreaterThan(sel.startMs);
    const done = endDrag(g, 1, mid + 60, geom, view);
    expect(done.gesture).toEqual(IDLE);
    expect(done.selection).toEqual(live);
    expect(endDrag(beginMove(1, sel, mid), 1, mid + 1, geom, view).selection).toBeNull();
    const cancelled = moveDrag(beginMove(2, sel, mid), 2, mid + 30);
    expect(cancelDrag(cancelled, 2)).toEqual(IDLE);
    expect(moveDrag(g, 9, 5)).toBe(g); // other pointer ignored
  });
});

describe("drawing a series as its HELD value", () => {
  const win = { startMs: T0, endMs: T0 + 60 * MIN };
  const st = (min: number, w: number | null): ValueState => ({ timeMs: T0 + min * MIN, value: w });

  it("a sensor that only reports on change stays FLAT between reports (no diagonals)", () => {
    const pts = heldBucketPoints([st(0, 500), st(50, 1500)], win, MIN);
    const before = pts.filter((p) => p.t < T0 + 49 * MIN);
    expect(before.length).toBeGreaterThan(40);
    for (const p of before) expect(p.v).toBe(500); // every bucket still 500, not a ramp toward 1500
    expect(pts.filter((p) => p.t > T0 + 51 * MIN).every((p) => p.v === 1500)).toBe(true);
  });

  it("buckets are the time-weighted mean of the held value", () => {
    // 500 W for 1 min of a 5 min bucket, then 1500 W for 4 min
    const out = heldBucketPoints([st(0, 500), st(1, 1500)], { startMs: T0, endMs: T0 + 5 * MIN }, 5 * MIN);
    expect(out).toHaveLength(1);
    expect(out[0]!.v).toBeCloseTo((500 * 1 + 1500 * 4) / 5, 6);
  });

  it("unknown time is a gap (one null, not one per bucket); data resumes after it", () => {
    const out = heldBucketPoints([st(0, 800), st(10, null), st(30, 800)], win, MIN);
    const nulls = out.filter((p) => p.v === null);
    expect(nulls).toHaveLength(1);
    expect(out.some((p) => p.v === 800 && p.t > T0 + 31 * MIN)).toBe(true);
  });

  it("holds the anchor from before the window, and never starts with a null", () => {
    const out = heldBucketPoints([{ timeMs: T0 - 5 * HOUR, value: 321 }], win, 5 * MIN);
    expect(out.every((p) => p.v === 321)).toBe(true);
    expect(out[0]!.t).toBeGreaterThanOrEqual(win.startMs);
    expect(heldBucketPoints([st(30, 100)], win, MIN)[0]!.v).toBe(100); // nothing before the first reading: no leading null
  });

  it("no data at all gives no points; unsorted input and duplicates are fine", () => {
    expect(heldBucketPoints([], win, MIN)).toEqual([]);
    const out = heldBucketPoints([st(30, 900), st(0, 100), st(0, 200)], win, 30 * MIN);
    expect(out.map((p) => p.v)).toEqual([200, 900]); // last duplicate wins
  });
});

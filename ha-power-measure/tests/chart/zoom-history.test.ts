import { describe, expect, it } from "vitest";
import {
  beginDrag,
  clampRange,
  endDrag,
  popView,
  pushView,
  revealRange,
  sameRange,
  type PlotGeometry,
} from "../../src/chart/selection-model";

const H = 3_600_000;
const bounds = { startMs: 0, endMs: 24 * H };
const geom: PlotGeometry = { left: 50, width: 500 };
const r = (a: number, b: number) => ({ startMs: a * H, endMs: b * H });

describe("zoom history", () => {
  it("zooming in from the full window remembers nothing (back from there is the full window anyway)", () => {
    expect(pushView([], bounds, bounds)).toEqual([]);
  });

  it("each zoom in remembers the level it left; stepping back walks them in reverse", () => {
    let history = pushView([], bounds, bounds); // full -> 6..18 (nothing to remember)
    const a = r(6, 18);
    history = pushView(history, a, bounds); // 6..18 -> 10..14
    const b = r(10, 14);
    history = pushView(history, b, bounds); // 10..14 -> 11..12
    const c = r(11, 12);

    const one = popView(history, c, bounds);
    expect(one.view).toEqual(b);
    const two = popView(one.history, one.view, bounds);
    expect(two.view).toEqual(a);
    const three = popView(two.history, two.view, bounds);
    expect(three.view).toEqual(bounds); // nothing left: everything
    expect(three.history).toEqual([]);
  });

  it("with no history, back means the whole window", () => {
    expect(popView([], r(10, 12), bounds).view).toEqual(bounds);
  });

  it("an entry equal to the current view is skipped, so one step always changes something", () => {
    const a = r(6, 18);
    const out = popView([a, a], a, bounds);
    expect(out.view).toEqual(bounds);
  });

  it("does not add the same level twice in a row, and keeps a bounded history", () => {
    const a = r(6, 18);
    expect(pushView([a], a, bounds)).toEqual([a]);
    let history: Array<{ startMs: number; endMs: number }> = [];
    for (let i = 1; i <= 40; i++) history = pushView(history, { startMs: i * 1000, endMs: i * 1000 + 5_000_000 }, bounds);
    expect(history.length).toBeLessThanOrEqual(24);
    expect(history[history.length - 1]!.startMs).toBe(40_000); // the newest is kept
  });

  it("sameRange compares both ends and tolerates null", () => {
    expect(sameRange(r(1, 2), r(1, 2))).toBe(true);
    expect(sameRange(r(1, 2), r(1, 3))).toBe(false);
    expect(sameRange(null, r(1, 2))).toBe(false);
  });
});

describe("a zoom press with no zone", () => {
  it("is 'back' for a zoom drag that never became a zone, not for a measure drag", () => {
    const view = r(0, 24);
    const zoomClick = endDrag(beginDrag(1, 100, "zoom"), 1, 102, geom, view);
    expect(zoomClick.kind).toBe("back");
    const measureClick = endDrag(beginDrag(1, 100, "measure"), 1, 102, geom, view);
    expect(measureClick.kind).toBe("none");
    const realZoom = endDrag(beginDrag(1, 100, "zoom"), 1, 300, geom, view);
    expect(realZoom.kind).toBe("zoom");
  });
});

describe("revealRange", () => {
  it("leaves the view alone when the range is already visible", () => {
    const view = r(6, 18);
    expect(revealRange(view, r(8, 10), bounds)).toBe(view);
  });

  it("slides the view (same length) to a range that fits it", () => {
    const view = r(6, 18);
    const out = revealRange(view, r(19, 21), bounds);
    expect(out.endMs - out.startMs).toBe(12 * H);
    expect(out.endMs).toBeGreaterThanOrEqual(21 * H);
    expect(out.startMs).toBeLessThanOrEqual(19 * H);
    const back = revealRange(view, r(1, 3), bounds);
    expect(back.endMs - back.startMs).toBe(12 * H);
    expect(back.startMs).toBeLessThanOrEqual(1 * H);
  });

  it("zooms out when the range is longer than the view, to just the range with a small margin", () => {
    const view = r(10, 12);
    const out = revealRange(view, r(4, 20), bounds);
    expect(out.startMs).toBeLessThan(4 * H);
    expect(out.endMs).toBeGreaterThan(20 * H);
    expect(out.endMs - out.startMs).toBeLessThan(18 * H); // margin only, not the whole day
  });

  it("never leaves the bounds", () => {
    const out = revealRange(r(10, 12), { startMs: 0, endMs: 24 * H }, bounds);
    expect(out.startMs).toBeGreaterThanOrEqual(0);
    expect(out.endMs).toBeLessThanOrEqual(24 * H);
    const edge = revealRange(r(10, 12), r(0, 24), bounds);
    expect(edge).toEqual(bounds);
  });
});

describe("clampRange", () => {
  it("pulls a range back to the bounds and gives null when nothing is left", () => {
    expect(clampRange({ startMs: -5 * H, endMs: 3 * H }, bounds)).toEqual({ startMs: 0, endMs: 3 * H });
    expect(clampRange({ startMs: 20 * H, endMs: 30 * H }, bounds)).toEqual({ startMs: 20 * H, endMs: 24 * H });
    expect(clampRange({ startMs: 30 * H, endMs: 40 * H }, bounds)).toBeNull();
    expect(clampRange({ startMs: -9 * H, endMs: -1 * H }, bounds)).toBeNull();
  });
});

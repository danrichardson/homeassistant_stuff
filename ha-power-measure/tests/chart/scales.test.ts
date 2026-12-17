import { describe, expect, it } from "vitest";
import { decimate, nearestPointIndex, niceStep, timeTicks, valueAxis, type ChartPoint } from "../../src/chart/scales";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 19, 0, 0);

describe("value axis", () => {
  it("anchors non-negative data at zero with nice ticks", () => {
    const axis = valueAxis([0, 120, 2440, 2500]);
    expect(axis.min).toBe(0);
    expect(axis.max).toBeGreaterThanOrEqual(2500);
    expect(axis.ticks[0]).toBe(0);
    expect(axis.ticks.at(-1)).toBe(axis.max);
  });

  it("handles negative and flat data", () => {
    const neg = valueAxis([-1000, 500]);
    expect(neg.min).toBeLessThanOrEqual(-1000);
    expect(neg.max).toBeGreaterThanOrEqual(500);
    expect(valueAxis([5, 5]).max).toBeGreaterThan(valueAxis([5, 5]).min);
    expect(valueAxis([])).toEqual({ min: 0, max: 1, ticks: [0, 1] });
  });

  it("niceStep returns 1/2/5 x 10^k", () => {
    expect(niceStep(3000, 5)).toBe(1000);
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(0, 5)).toBe(1);
  });
});

describe("time ticks", () => {
  it("aligns to zone boundaries and stays inside the view", () => {
    const view = { startMs: T0 + 7 * MIN, endMs: T0 + 3 * HOUR };
    const ticks = timeTicks(view, 0);
    expect(ticks.length).toBeGreaterThan(2);
    for (const t of ticks) {
      expect(t).toBeGreaterThanOrEqual(view.startMs);
      expect(t).toBeLessThanOrEqual(view.endMs);
      expect(t % (10 * MIN)).toBe(0);
    }
  });

  it("applies the zone offset so ticks land on LOCAL boundaries", () => {
    const offset = -8 * HOUR; // PST
    const view = { startMs: T0 + 1 * HOUR, endMs: T0 + 25 * HOUR };
    for (const t of timeTicks(view, offset)) expect((t + offset) % HOUR).toBe(0);
  });

  it("never fewer than four marks: a narrow 24 h graph steps every 6 hours, not 12", () => {
    const view = { startMs: T0 + 30 * MIN, endMs: T0 + 24 * HOUR + 30 * MIN };
    const ticks = timeTicks(view, 0, 3);
    expect(ticks.length).toBe(4);
    for (const t of ticks) expect(t % (6 * HOUR)).toBe(0);
    // wide: every 3 hours
    for (const t of timeTicks(view, 0, 9)) expect(t % (3 * HOUR)).toBe(0);
  });

  it("returns nothing for an empty view", () => {
    expect(timeTicks({ startMs: T0, endMs: T0 }, 0)).toEqual([]);
  });
});

describe("decimate", () => {
  const series = (n: number): ChartPoint[] =>
    Array.from({ length: n }, (_, i) => ({ t: T0 + i * 1000, v: i % 100 === 50 ? 5000 : 100 }));
  const view = { startMs: T0, endMs: T0 + 20_000 * 1000 };

  it("bounds the point count but keeps peaks", () => {
    const pts = series(20_000);
    const out = decimate(pts, view, 300);
    expect(out.length).toBeLessThan(pts.length);
    expect(out.length).toBeLessThanOrEqual(300 * 4);
    expect(Math.max(...out.map((p) => p.v as number))).toBe(5000);
    for (let i = 1; i < out.length; i++) expect(out[i]!.t).toBeGreaterThanOrEqual(out[i - 1]!.t);
  });

  it("returns small series untouched and preserves gaps", () => {
    const small: ChartPoint[] = [{ t: T0, v: 1 }, { t: T0 + 1, v: null }, { t: T0 + 2, v: 2 }];
    expect(decimate(small, view, 300)).toEqual(small);
    const big = series(20_000);
    big[10_000] = { t: big[10_000]!.t, v: null };
    expect(decimate(big, view, 300).some((p) => p.v === null)).toBe(true);
  });
});

describe("nearestPointIndex", () => {
  const pts: ChartPoint[] = [10, 20, 30, 40].map((t) => ({ t, v: t }));
  it("finds the closest point", () => {
    expect(nearestPointIndex(pts, 24)).toBe(1);
    expect(nearestPointIndex(pts, 26)).toBe(2);
    expect(nearestPointIndex(pts, -100)).toBe(0);
    expect(nearestPointIndex(pts, 999)).toBe(3);
    expect(nearestPointIndex([], 5)).toBeNull();
  });
});

describe("axes that are not anchored at zero (levels and counters)", () => {
  it("fit the data with a little room instead of starting at zero", () => {
    const axis = valueAxis([20, 24], 5, false);
    expect(axis.min).toBeGreaterThan(0);
    expect(axis.min).toBeLessThanOrEqual(20);
    expect(axis.max).toBeGreaterThanOrEqual(24);
    expect(valueAxis([20, 24], 5, true).min).toBe(0); // a power axis still starts at zero
  });

  it("never pad into negative values when everything is non-negative (a counter that starts at 0)", () => {
    const axis = valueAxis([0, 1250], 5, false);
    expect(axis.min).toBe(0);
    expect(axis.ticks[0]).toBe(0);
  });

  it("negative data is still shown, and a constant value still gets a span", () => {
    expect(valueAxis([-5, 3], 5, false).min).toBeLessThanOrEqual(-5);
    const flat = valueAxis([7, 7, 7], 5, false);
    expect(flat.max).toBeGreaterThan(flat.min);
  });
});


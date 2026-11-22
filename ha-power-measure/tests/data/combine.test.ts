import { describe, expect, it } from "vitest";
import { POWER_INFO } from "../../src/math/units";
import { buildQuantityResult, combineResults, sourceLabel } from "../../src/data/coverage";
import { measureRanges } from "../../src/data/measure";
import type { MeanBin, ValueState, TimeRange } from "../../src/data/types";
import { emptyCore, integrateStates } from "../../src/math/integrate";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 19, 10, 0);
const range = (fromMin: number, toMin: number): TimeRange => ({ startMs: T0 + fromMin * MIN, endMs: T0 + toMin * MIN });
const raw = (states: ValueState[], r: TimeRange) => buildQuantityResult(r, integrateStates(states, r), "raw", POWER_INFO);
const st = (min: number, w: number | null): ValueState => ({ timeMs: T0 + min * MIN, value: w });

describe("adding up several ranges of one series", () => {
  it("energy is the sum, duration is the sum of the range lengths", () => {
    const states = [st(-5, 1000)];
    const a = raw(states, range(0, 60)); // 1 kWh
    const b = raw(states, range(120, 150)); // 0.5 kWh
    const c = combineResults([a, b]);
    expect(c.signedQty).toBeCloseTo(1.5, 9);
    expect(c.consumptionQty).toBeCloseTo(1.5, 9);
    expect(c.durationSeconds).toBe(90 * 60);
    expect(c.coveredSeconds).toBe(90 * 60);
    expect(c.averageValue).toBeCloseTo(1000, 6);
    expect(c.quality).toBe("complete");
    expect(c.reliable).toBe(true);
    expect(c.parts).toHaveLength(2);
    expect(c.range).toEqual({ startMs: T0, endMs: T0 + 150 * MIN }); // the hull
  });

  it("average power is energy over the time it covers, not the mean of the means", () => {
    const states = [st(-5, 1000), st(60, 100)];
    const a = raw(states, range(0, 60)); // 1000 W for 1 h
    const b = raw(states, range(60, 360)); // 100 W for 5 h
    const c = combineResults([a, b]);
    expect(c.signedQty).toBeCloseTo(1 + 0.5, 9);
    expect(c.averageValue).toBeCloseTo(1500 / 6, 6); // 250 W, not (1000 + 100) / 2
  });

  it("one result is returned as is", () => {
    const a = raw([st(-5, 500)], range(0, 60));
    expect(combineResults([a])).toBe(a);
    expect(() => combineResults([])).toThrow();
  });

  it("order of the inputs does not matter; parts come back in time order", () => {
    const states = [st(-5, 1000)];
    const a = raw(states, range(0, 30));
    const b = raw(states, range(60, 90));
    const fwd = combineResults([a, b]);
    const rev = combineResults([b, a]);
    expect(rev.signedQty).toBe(fwd.signedQty);
    expect(rev.parts!.map((p) => p.range.startMs)).toEqual(fwd.parts!.map((p) => p.range.startMs));
  });

  it("a range with no data is NOT counted as 0: the total is partial and not reliable", () => {
    const a = raw([st(-5, 1000)], range(0, 60));
    const none = raw([], range(120, 180));
    expect(none.quality).toBe("unavailable");
    const c = combineResults([a, none]);
    expect(c.signedQty).toBeCloseTo(1, 9);
    expect(c.quality).toBe("partial");
    expect(c.reliable).toBe(false);
    expect(c.durationSeconds).toBe(2 * HOUR / 1000);
    expect(c.coverageRatio).toBeCloseTo(0.5, 6);
    expect(c.warnings[0]).toMatch(/1 range had no data/);
  });

  it("all ranges without data: unavailable, never 0 kWh", () => {
    const c = combineResults([raw([], range(0, 60)), raw([], range(120, 180))]);
    expect(c.quality).toBe("unavailable");
    expect(c.signedQty).toBeNull();
    expect(c.averageValue).toBeNull();
  });

  it("negative power in any range means net energy for the total, and no consumption figure", () => {
    const a = raw([st(-5, 1000)], range(0, 60));
    const neg = raw([st(-5, -400)], range(120, 180));
    const c = combineResults([a, neg]);
    expect(c.signedQty).toBeCloseTo(1 - 0.4, 9);
    expect(c.consumptionQty).toBeNull();
  });

  it("filled gaps add up, and any unreliable range makes the total unreliable", () => {
    const gappy = [st(-5, 1000), st(10, null), st(50, 1000)]; // 40 of 60 min bridged: over the 20% limit
    const a = raw(gappy, range(0, 60));
    expect(a.reliable).toBe(false);
    const b = raw([st(-5, 1000)], range(120, 180));
    const c = combineResults([a, b]);
    expect(c.reliable).toBe(false);
    expect(c.filledSeconds).toBeCloseTo(a.filledSeconds, 6);
    expect(c.filledGaps).toHaveLength(1);
  });

  it("the source is the coarsest one used, and the label lists every one", () => {
    const a = raw([st(-5, 1000)], range(0, 60));
    const bins: MeanBin[] = [
      { startMs: T0 + 120 * MIN, endMs: T0 + 180 * MIN, meanValue: 1000, source: "statistics_5minute" },
    ];
    // build a statistics-based result for the second range through the real pipeline
    const b = measureRangesResult(bins);
    const c = combineResults([a, b]);
    expect(c.source).toBe("statistics_5minute");
    expect(sourceLabel(c)).toBe("Recorder history + 5-minute statistics");
    expect(c.quality).toBe("estimated");
  });
});

function measureRangesResult(bins: MeanBin[]) {
  // a stats-only result for range(120, 180) without importing the integrator for bins separately
  const r = range(120, 180);
  const core = {
    ...emptyCore(),
    valueMs: 1000 * 60 * MIN,
    coveredMs: 60 * MIN,
    contributors: bins.length,
    minValue: 1000,
  };
  return buildQuantityResult(r, core, "statistics_5minute", POWER_INFO);
}

describe("measureRanges (several ranges of one series through the real source policy)", () => {
  const deps = (states: ValueState[]) => ({
    info: POWER_INFO,
    getRaw: async () => states,
    getBins: async () => [],
  });

  it("measures each range and adds them", async () => {
    const out = await measureRanges([range(0, 60), range(120, 180)], deps([st(-5, 2000)]));
    expect(out.best.signedQty).toBeCloseTo(4, 9);
    expect(out.best.parts).toHaveLength(2);
    expect(out.tried.length).toBeGreaterThanOrEqual(2);
  });

  it("one range is just measureRange", async () => {
    const out = await measureRanges([range(0, 60)], deps([st(-5, 2000)]));
    expect(out.best.signedQty).toBeCloseTo(2, 9);
    expect(out.best.parts).toBeUndefined();
  });

  it("a range whose history fails counts as unknown time; the others still add up", async () => {
    const flaky = {
      info: POWER_INFO,
      getRaw: async (r: TimeRange) => {
        if (r.startMs === range(120, 180).startMs) throw new Error("boom");
        return [st(-5, 1000)];
      },
      getBins: async (r: TimeRange) => {
        if (r.startMs === range(120, 180).startMs) throw new Error("boom");
        return [];
      },
    };
    const out = await measureRanges([range(0, 60), range(120, 180)], flaky);
    expect(out.best.signedQty).toBeCloseTo(1, 9);
    expect(out.best.quality).toBe("partial");
    expect(out.best.reliable).toBe(false);
  });

  it("when every range fails it throws, so the card can show the error", async () => {
    const dead = {
      info: POWER_INFO,
      getRaw: async () => {
        throw new Error("down");
      },
      getBins: async () => {
        throw new Error("down");
      },
    };
    await expect(measureRanges([range(0, 60), range(120, 180)], dead)).rejects.toThrow("down");
    await expect(measureRanges([], dead)).rejects.toThrow();
  });
});

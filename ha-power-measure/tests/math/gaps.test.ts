import { describe, expect, it } from "vitest";
import { POWER_INFO } from "../../src/math/units";
import { buildQuantityResult, MAX_FILLED_FRACTION, pickBestResult } from "../../src/data/coverage";
import { measureRange } from "../../src/data/measure";
import type { MeanBin, ValueState } from "../../src/data/types";
import { fillGaps } from "../../src/math/gaps";
import { integrateStates } from "../../src/math/integrate";
import { integrateMeanBins } from "../../src/math/integrate-statistics";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 19, 11, 0);

const raw = (states: ValueState[], a: number, b: number) =>
  buildQuantityResult({ startMs: a, endMs: b }, integrateStates(states, { startMs: a, endMs: b }), "raw", POWER_INFO);

describe("fillGaps (pure)", () => {
  const seg = (s: number, e: number, w: number) => ({ startMs: T0 + s * MIN, endMs: T0 + e * MIN, value: w });

  it("bridges an internal gap with the average of its two neighbours (a straight line)", () => {
    const f = fillGaps(T0, T0 + 30 * MIN, [seg(0, 10, 1000), seg(20, 30, 3000)]);
    expect(f.filledMs).toBe(10 * MIN);
    expect(f.filledValueMs).toBe(2000 * 10 * MIN);
    expect(f.filledGaps).toEqual([{ startMs: T0 + 10 * MIN, endMs: T0 + 20 * MIN }]);
    expect(f.unfilledMs).toBe(0);
  });

  it("never fills the start or the end of the range (one neighbour only)", () => {
    const f = fillGaps(T0, T0 + 30 * MIN, [seg(5, 25, 1000)]);
    expect(f.filledMs).toBe(0);
    expect(f.unfilledMs).toBe(10 * MIN);
    expect(f.unfilledGaps).toEqual([
      { startMs: T0, endMs: T0 + 5 * MIN },
      { startMs: T0 + 25 * MIN, endMs: T0 + 30 * MIN },
    ]);
  });

  it("no data at all is entirely unfilled", () => {
    const f = fillGaps(T0, T0 + HOUR, []);
    expect(f.unfilledMs).toBe(HOUR);
    expect(f.filledMs).toBe(0);
  });

  it("touching segments leave no gap, and several internal gaps are all filled", () => {
    const f = fillGaps(T0, T0 + 40 * MIN, [seg(0, 10, 100), seg(10, 15, 100), seg(20, 25, 300), seg(30, 40, 500)]);
    expect(f.filledGaps).toHaveLength(2);
    expect(f.filledMs).toBe(10 * MIN);
    expect(f.filledValueMs).toBe(200 * 5 * MIN + 400 * 5 * MIN);
  });
});

describe("a hole too small to matter", () => {
  it("is bridged without a word: 3 seconds in three hours is not worth a note", () => {
    const states: ValueState[] = [
      { timeMs: T0, value: 1000 },
      { timeMs: T0 + 100 * MIN, value: null },
      { timeMs: T0 + 100 * MIN + 3000, value: 1000 },
    ];
    const r = raw(states, T0, T0 + 180 * MIN);
    expect(r.filledSeconds).toBe(3); // still counted, and still in the debug drawer
    expect(r.reliable).toBe(true);
    expect(r.quality).toBe("complete");
    expect(r.warnings).toEqual([]);
  });
});

describe("raw history with a sensor blip", () => {
  it("a short 'unavailable' in the middle is bridged: full coverage, reliable, note says so", () => {
    const states: ValueState[] = [
      { timeMs: T0, value: 1000 },
      { timeMs: T0 + 100 * MIN, value: null }, // 3 minute blip
      { timeMs: T0 + 103 * MIN, value: 1000 },
    ];
    const r = raw(states, T0, T0 + 200 * MIN);
    expect(r.quality).toBe("complete");
    expect(r.coverageRatio).toBe(1);
    expect(r.reliable).toBe(true);
    expect(r.filledSeconds).toBe(180);
    expect(r.signedQty).toBeCloseTo((1000 * 200) / 60 / 1000, 9); // as if the blip never happened
    expect(r.warnings.join(" ")).toMatch(/Filled 1 gap \(3 min\)/);
    expect(r.warnings.join(" ")).not.toMatch(/rough estimate/);
    expect(r.warnings.join(" ")).not.toMatch(/Incomplete/);
  });

  it("interpolates between DIFFERENT neighbours", () => {
    const r = raw(
      [
        { timeMs: T0, value: 1000 },
        { timeMs: T0 + 10 * MIN, value: null },
        { timeMs: T0 + 20 * MIN, value: 3000 },
      ],
      T0,
      T0 + 30 * MIN,
    );
    // 10 min @1 kW + 10 min bridged at mean 2 kW + 10 min @3 kW
    expect(r.signedQty).toBeCloseTo((1000 * 10 + 2000 * 10 + 3000 * 10) / 60 / 1000, 9);
    expect(r.averageValue).toBeCloseTo(2000, 6);
  });

  it("filled time over the limit is still estimated but flagged NOT reliable", () => {
    const states: ValueState[] = [
      { timeMs: T0, value: 1000 },
      { timeMs: T0 + 10 * MIN, value: null },
      { timeMs: T0 + 40 * MIN, value: 1000 }, // 30 of 60 minutes bridged = 50%
    ];
    const r = raw(states, T0, T0 + HOUR);
    expect(r.signedQty).toBeCloseTo(1, 9);
    expect(r.quality).toBe("complete");
    expect(r.reliable).toBe(false);
    expect(r.warnings.join(" ")).toMatch(/more than 20% of the range, so treat this as a rough estimate/);
    expect(MAX_FILLED_FRACTION).toBe(0.2);
  });

  it("exactly at the limit still passes", () => {
    const states: ValueState[] = [
      { timeMs: T0, value: 500 },
      { timeMs: T0 + 10 * MIN, value: null },
      { timeMs: T0 + 22 * MIN, value: 500 }, // 12 of 60 = 20%
    ];
    expect(raw(states, T0, T0 + HOUR).reliable).toBe(true);
  });

  it("an unreadable START or END is NOT bridged: partial, unreliable, stated plainly", () => {
    const lateStart = raw([{ timeMs: T0 + 10 * MIN, value: 1000 }], T0, T0 + 30 * MIN);
    expect(lateStart.quality).toBe("partial");
    expect(lateStart.reliable).toBe(false);
    expect(lateStart.unfilledSeconds).toBe(600);
    expect(lateStart.filledSeconds).toBe(0);
    expect(lateStart.warnings.join(" ")).toMatch(/Incomplete history: 67% covered/);
    const earlyEnd = raw([{ timeMs: T0, value: 1000 }, { timeMs: T0 + 15 * MIN, value: null }], T0, T0 + 30 * MIN);
    expect(earlyEnd.quality).toBe("partial");
    expect(earlyEnd.signedQty).toBeCloseTo(0.25, 9);
  });

  it("two separate blips are counted and added up", () => {
    const states: ValueState[] = [
      { timeMs: T0, value: 800 },
      { timeMs: T0 + 20 * MIN, value: null },
      { timeMs: T0 + 21 * MIN, value: 800 },
      { timeMs: T0 + 40 * MIN, value: null },
      { timeMs: T0 + 42 * MIN, value: 800 },
    ];
    const r = raw(states, T0, T0 + HOUR);
    expect(r.filledGaps).toHaveLength(2);
    expect(r.filledSeconds).toBe(180);
    expect(r.warnings.join(" ")).toMatch(/Filled 2 gaps \(3 min\)/);
  });
});

describe("statistics bins with a missing bin", () => {
  const bin = (s: number, mean: number | null): MeanBin => ({
    startMs: T0 + s * MIN,
    endMs: T0 + (s + 5) * MIN,
    meanValue: mean,
    source: "statistics_5minute",
  });

  it("a missing bin between two known bins is bridged and shown as filled", () => {
    const bins = Array.from({ length: 12 }, (_, i) => (i === 5 ? null : bin(i * 5, 1200))).filter(
      (b): b is MeanBin => b !== null,
    );
    const r = buildQuantityResult({ startMs: T0, endMs: T0 + HOUR }, integrateMeanBins(bins, { startMs: T0, endMs: T0 + HOUR }), "statistics_5minute", POWER_INFO);
    expect(r.filledSeconds).toBe(300);
    expect(r.quality).toBe("estimated");
    expect(r.reliable).toBe(true); // 5 of 60 minutes
    expect(r.signedQty).toBeCloseTo(1.2, 9);
  });

  it("a null mean counts as missing too", () => {
    const bins = [bin(0, 600), bin(5, null), bin(10, 600)];
    const r = buildQuantityResult({ startMs: T0, endMs: T0 + 15 * MIN }, integrateMeanBins(bins, { startMs: T0, endMs: T0 + 15 * MIN }), "statistics_5minute", POWER_INFO);
    expect(r.filledSeconds).toBe(300);
    expect(r.signedQty).toBeCloseTo(0.15, 9);
  });
});

describe("source choice with interpolation", () => {
  const range = { startMs: T0, endMs: T0 + HOUR };
  const mostlyFilledRaw = () =>
    raw([{ timeMs: T0, value: 1000 }, { timeMs: T0 + 10 * MIN, value: null }, { timeMs: T0 + 50 * MIN, value: 1000 }], T0, T0 + HOUR);
  const cleanFive = (): ReturnType<typeof raw> =>
    buildQuantityResult(
      range,
      integrateMeanBins(
        Array.from({ length: 12 }, (_, i) => ({ startMs: T0 + i * 5 * MIN, endMs: T0 + (i + 1) * 5 * MIN, meanValue: 900, source: "statistics_5minute" as const })),
        range,
      ),
      "statistics_5minute",
      POWER_INFO,
    );

  it("a reliable 5-minute result beats a raw result that is mostly interpolated", () => {
    expect(mostlyFilledRaw().reliable).toBe(false);
    expect(pickBestResult([mostlyFilledRaw(), cleanFive()])?.source).toBe("statistics_5minute");
  });

  it("when both are reliable the finer source still wins", () => {
    const smallBlip = raw([{ timeMs: T0, value: 1000 }, { timeMs: T0 + 10 * MIN, value: null }, { timeMs: T0 + 12 * MIN, value: 1000 }], T0, T0 + HOUR);
    expect(smallBlip.reliable).toBe(true);
    expect(pickBestResult([smallBlip, cleanFive()])?.source).toBe("raw");
  });

  it("measureRange keeps looking when raw is mostly interpolated, and stops on the reliable one", async () => {
    const calls: string[] = [];
    const out = await measureRange(range, {
      info: POWER_INFO,
      getRaw: async () => {
        calls.push("raw");
        return [{ timeMs: T0, value: 1000 }, { timeMs: T0 + 10 * MIN, value: null }, { timeMs: T0 + 50 * MIN, value: 1000 }];
      },
      getBins: async (_r, period) => {
        calls.push(period);
        return Array.from({ length: 12 }, (_, i) => ({ startMs: T0 + i * 5 * MIN, endMs: T0 + (i + 1) * 5 * MIN, meanValue: 900, source: "statistics_5minute" as const }));
      },
    });
    expect(calls).toEqual(["raw", "5minute"]);
    expect(out.best.source).toBe("statistics_5minute");
  });

  it("if nothing is reliable the best representation is still returned (rough, flagged)", async () => {
    const out = await measureRange(range, {
      info: POWER_INFO,
      getRaw: async () => [{ timeMs: T0, value: 1000 }, { timeMs: T0 + 10 * MIN, value: null }, { timeMs: T0 + 50 * MIN, value: 1000 }],
      getBins: async () => [],
    });
    expect(out.best.source).toBe("raw");
    expect(out.best.reliable).toBe(false);
    expect(out.best.signedQty).not.toBeNull();
  });
});

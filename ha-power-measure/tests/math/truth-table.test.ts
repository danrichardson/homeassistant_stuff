import { describe, expect, it } from "vitest";
import { buildQuantityResult } from "../../src/data/coverage";
import type { MeanBin, ValueState } from "../../src/data/types";
import { estimateCost } from "../../src/math/cost";
import { integrateMeanBins } from "../../src/math/integrate-statistics";
import { integrateStates } from "../../src/math/integrate";
import { parseValue, unitFactor, POWER_INFO } from "../../src/math/units";

// Brief section 9.1: deterministic reference values. These are exact
// synthetic cases, NOT the screenshot's eyeballed ~1.9-2.0 kWh.

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 19, 11, 0, 0); // 03:00 PST, but only UTC matters here
const EPS = 1e-9;

const raw = (states: ValueState[], startMs: number, endMs: number) =>
  buildQuantityResult({ startMs, endMs }, integrateStates(states, { startMs, endMs }), "raw", POWER_INFO);

const stats = (
  bins: MeanBin[],
  startMs: number,
  endMs: number,
  source: "statistics_5minute" | "statistics_hour" = "statistics_5minute",
) =>
  buildQuantityResult(
    { startMs, endMs },
    integrateMeanBins(bins, { startMs, endMs }),
    source,
    POWER_INFO,
  );

const bin = (
  startMs: number,
  lenMs: number,
  meanValue: number | null,
  source: "statistics_5minute" | "statistics_hour" = "statistics_5minute",
): MeanBin => ({ startMs, endMs: startMs + lenMs, meanValue, source });

describe("truth table (brief 9.1)", () => {
  it("constant load: 2,400 W for 45 min = 1.8 kWh", () => {
    const r = raw([{ timeMs: T0, value: 2400 }], T0, T0 + 45 * MIN);
    expect(r.signedQty).toBeCloseTo(1.8, 9);
    expect(r.consumptionQty).toBeCloseTo(1.8, 9);
    expect(r.coverageRatio).toBe(1);
    expect(r.quality).toBe("complete");
  });

  it("low constant: 600 W for 10 min = 0.1 kWh", () => {
    const r = raw([{ timeMs: T0, value: 600 }], T0, T0 + 10 * MIN);
    expect(Math.abs((r.signedQty as number) - 0.1)).toBeLessThan(EPS);
  });

  it("two levels: 600 W x10 min then 2,400 W x40 min = 1.7 kWh", () => {
    const r = raw(
      [
        { timeMs: T0, value: 600 },
        { timeMs: T0 + 10 * MIN, value: 2400 },
      ],
      T0,
      T0 + 50 * MIN,
    );
    expect(Math.abs((r.signedQty as number) - 1.7)).toBeLessThan(EPS);
  });

  it("full example with 0 W tail: still 1.7 kWh over 55 min, fully covered", () => {
    const r = raw(
      [
        { timeMs: T0, value: 600 },
        { timeMs: T0 + 10 * MIN, value: 2400 },
        { timeMs: T0 + 50 * MIN, value: 0 },
      ],
      T0,
      T0 + 55 * MIN,
    );
    expect(Math.abs((r.signedQty as number) - 1.7)).toBeLessThan(EPS);
    expect(r.durationSeconds).toBe(55 * 60);
    expect(r.coverageRatio).toBe(1);
    expect(r.quality).toBe("complete");
  });

  it("2.4 kW input unit: 2.4 kW for 45 min = 1.8 kWh", () => {
    const value = parseValue("2.4", unitFactor("kW") as number);
    expect(value).toBe(2400);
    const r = raw([{ timeMs: T0, value }], T0, T0 + 45 * MIN);
    expect(r.signedQty).toBeCloseTo(1.8, 9);
  });

  it("five-minute bin: mean 1,200 W over 5 min = 0.1 kWh", () => {
    const r = stats([bin(T0, 5 * MIN, 1200)], T0, T0 + 5 * MIN);
    expect(Math.abs((r.signedQty as number) - 0.1)).toBeLessThan(EPS);
    expect(r.partialBins).toBe(false);
    expect(r.quality).toBe("estimated");
    expect(r.source).toBe("statistics_5minute");
  });

  it("half bin overlap: 1,200 W bin, 2.5 min selected = 0.05 kWh, flagged partial bin", () => {
    const r = stats([bin(T0, 5 * MIN, 1200)], T0 + 1 * MIN, T0 + 3.5 * MIN);
    expect(Math.abs((r.signedQty as number) - 0.05)).toBeLessThan(EPS);
    expect(r.partialBins).toBe(true);
    expect(r.quality).toBe("estimated");
    expect(r.warnings.join(" ")).toMatch(/statistics bin/);
  });

  it("flat tariff: 1.8 kWh x $0.15 = $0.27", () => {
    expect(estimateCost(1.8, 0.15)).toBeCloseTo(0.27, 12);
  });

  it("zero power: 0 W over 2 h = 0 kWh with 100% coverage (explicitly measured)", () => {
    const r = raw([{ timeMs: T0, value: 0 }], T0, T0 + 2 * HOUR);
    expect(r.signedQty).toBe(0);
    expect(r.consumptionQty).toBe(0);
    expect(r.coverageRatio).toBe(1);
    expect(r.quality).toBe("complete");
  });

  it("crossing midnight: continuous 1 kW from 23:30 to 00:30 = 1 kWh", () => {
    const a = Date.UTC(2026, 10, 19, 23, 30);
    const b = Date.UTC(2026, 10, 20, 0, 30);
    const r = raw([{ timeMs: a - HOUR, value: 1000 }], a, b);
    expect(r.signedQty).toBeCloseTo(1, 9);
  });

  it("unknown state gap: 1 kW x15 min valid, 15 min unavailable = 0.25 kWh at 50% coverage", () => {
    const r = raw(
      [
        { timeMs: T0, value: 1000 },
        { timeMs: T0 + 15 * MIN, value: null },
      ],
      T0,
      T0 + 30 * MIN,
    );
    expect(r.signedQty).toBeCloseTo(0.25, 9);
    expect(r.coverageRatio).toBeCloseTo(0.5, 12);
    expect(r.quality).toBe("partial");
    expect(r.gaps).toEqual([{ startMs: T0 + 15 * MIN, endMs: T0 + 30 * MIN }]);
    expect(r.warnings.join(" ")).toMatch(/50% covered/);
    // average is over COVERED time, not divided by the full 30 min
    expect(r.averageValue).toBeCloseTo(1000, 6);
  });

  it("first valid sample after start: starts 10 min late, 1 kW x20 min = 0.333333 kWh, 2/3 coverage", () => {
    const r = raw([{ timeMs: T0 + 10 * MIN, value: 1000 }], T0, T0 + 30 * MIN);
    expect(r.signedQty).toBeCloseTo(1 / 3, 6);
    expect(r.coverageRatio).toBeCloseTo(2 / 3, 12);
    expect(r.quality).toBe("partial");
    expect(r.gaps).toEqual([{ startMs: T0, endMs: T0 + 10 * MIN }]);
  });

  it("hourly mean: 1.5 kW full-hour bin = 1.5 kWh, source=hour, quality=estimated", () => {
    const r = stats([bin(T0, HOUR, 1500, "statistics_hour")], T0, T0 + HOUR, "statistics_hour");
    expect(r.signedQty).toBeCloseTo(1.5, 9);
    expect(r.source).toBe("statistics_hour");
    expect(r.quality).toBe("estimated");
  });
});

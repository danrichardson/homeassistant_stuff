import { describe, expect, it } from "vitest";
import { buildQuantityResult, combineResults } from "../../src/data/coverage";
import { measureRange, measureRanges } from "../../src/data/measure";
import type { MeanBin, TimeRange, ValueState } from "../../src/data/types";
import { integrateMeanBins } from "../../src/math/integrate-statistics";
import { integrateStates } from "../../src/math/integrate";
import { classifySeries } from "../../src/math/units";
import { averageLabel, formatAverage, formatQty, formatValue } from "../../src/ui/format";

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 19, 10, 0);
const at = (min: number): number => T0 + min * MIN;
const range = (a: number, b: number): TimeRange => ({ startMs: at(a), endMs: at(b) });
const st = (min: number, value: number | null): ValueState => ({ timeMs: at(min), value });
const DEG = String.fromCharCode(176) + "C";
const TEMP = classifySeries({ unit: DEG })!;
const FLOW = classifySeries({ unit: "L/min" })!;
const raw = (states: ValueState[], r: TimeRange, info = TEMP) => buildQuantityResult(r, integrateStates(states, r), "raw", info);

describe("a level (temperature, humidity ...)", () => {
  it("reports the time-weighted average, the extremes, the first and last reading, and no total", () => {
    // 20 C for the first 30 minutes, 22 C for the second 30
    const r = raw([st(-5, 20), st(30, 22)], range(0, 60));
    expect(r.info.kind).toBe("level");
    expect(r.averageValue).toBeCloseTo(21, 9);
    expect(r.minValue).toBe(20);
    expect(r.maxValue).toBe(22);
    expect(r.firstValue).toBe(20);
    expect(r.lastValue).toBe(22);
    expect(r.signedQty).toBeNull(); // a temperature has no total
    expect(r.consumptionQty).toBeNull();
    expect(r.tiers).toBeUndefined();
    expect(r.quality).toBe("complete");
  });

  it("is time-weighted, not an average of readings", () => {
    // 10 for 10 minutes, then 40 for 50 minutes
    const r = raw([st(-1, 10), st(10, 40)], range(0, 60));
    expect(r.averageValue).toBeCloseTo((10 * 10 + 40 * 50) / 60, 9);
  });

  it("negative values are normal for a level: no 'net energy' warning", () => {
    const r = raw([st(-1, -5), st(30, 3)], range(0, 60));
    expect(r.minValue).toBe(-5);
    expect(r.warnings.join(" ")).not.toMatch(/Negative/);
    expect(r.quality).toBe("complete");
  });

  it("missing time is known-only, never counted as zero degrees", () => {
    const r = raw([st(30, 20)], range(0, 60)); // nothing before 10:30
    expect(r.quality).toBe("partial");
    expect(r.averageValue).toBeCloseTo(20, 9);
    expect(r.warnings.join(" ")).toMatch(/Values are for the known time only/);
    expect(raw([], range(0, 60)).quality).toBe("unavailable");
    expect(raw([], range(0, 60)).averageValue).toBeNull();
  });

  it("from statistics it uses each bin's own min and max, not just the means", () => {
    const bins: MeanBin[] = [
      { startMs: at(0), endMs: at(30), meanValue: 20, minValue: 18.5, maxValue: 21.5, source: "statistics_5minute" },
      { startMs: at(30), endMs: at(60), meanValue: 22, minValue: 21, maxValue: 24.5, source: "statistics_5minute" },
    ];
    const r = buildQuantityResult(range(0, 60), integrateMeanBins(bins, range(0, 60)), "statistics_5minute", TEMP);
    expect(r.averageValue).toBeCloseTo(21, 9);
    expect(r.minValue).toBe(18.5);
    expect(r.maxValue).toBe(24.5);
    expect(r.quality).toBe("estimated");
  });

  it("statistics bins without min / max fall back to their means", () => {
    const bins: MeanBin[] = [{ startMs: at(0), endMs: at(60), meanValue: 20, source: "statistics_5minute" }];
    const r = buildQuantityResult(range(0, 60), integrateMeanBins(bins, range(0, 60)), "statistics_5minute", TEMP);
    expect(r.minValue).toBe(20);
    expect(r.maxValue).toBe(20);
  });

  it("goes through measureRange like any series, using the same source policy", async () => {
    const out = await measureRange(range(0, 60), { info: TEMP, getRaw: async () => [st(-1, 21)], getBins: async () => [] });
    expect(out.best.info.kind).toBe("level");
    expect(out.best.averageValue).toBe(21);
  });

  it("several ranges: a time-weighted average over all of them, extremes over all, no total", () => {
    const a = raw([st(-1, 20)], range(0, 60)); // 1 h at 20
    const b = raw([st(-1, 24)], range(120, 300)); // 3 h at 24
    const c = combineResults([a, b]);
    expect(c.averageValue).toBeCloseTo((20 * 1 + 24 * 3) / 4, 9);
    expect(c.minValue).toBe(20);
    expect(c.maxValue).toBe(24);
    expect(c.signedQty).toBeNull();
    expect(c.firstValue).toBe(20);
    expect(c.lastValue).toBe(24);
    expect(c.parts).toHaveLength(2);
  });
});

describe("a flow (a quantity per time)", () => {
  it("integrates to a volume: 10 L/min for 30 minutes is 300 L", () => {
    const r = raw([st(-1, 10)], range(0, 30), FLOW);
    expect(r.info.kind).toBe("rate");
    expect(r.signedQty).toBeCloseTo(300, 9);
    expect(r.consumptionQty).toBeCloseTo(300, 9);
    expect(r.averageValue).toBeCloseTo(10, 9);
    expect(r.tiers).toBeUndefined(); // volume has no price per kWh
  });

  it("a flow that changes is integrated piece by piece", () => {
    // 0 L/min for 10 min, 12 L/min for 5 min, 0 after
    const r = raw([st(-1, 0), st(10, 12), st(15, 0)], range(0, 30), FLOW);
    expect(r.signedQty).toBeCloseTo(60, 9);
    expect(r.maxValue).toBe(12);
    expect(r.averageValue).toBeCloseTo(60 / 30, 9);
  });

  it("an hourly flow unit uses its own time base", () => {
    const m3h = classifySeries({ unit: `m${String.fromCharCode(179)}/h` })!;
    const r = raw([st(-1, 2)], range(0, 90), m3h); // 2 per hour for 1.5 h
    expect(r.signedQty).toBeCloseTo(3, 9);
  });

  it("several ranges add their volumes", async () => {
    const out = await measureRanges([range(0, 30), range(60, 90)], { info: FLOW, getRaw: async () => [st(-1, 10)], getBins: async () => [] });
    expect(out.best.signedQty).toBeCloseTo(600, 9);
    expect(out.best.info.qtyUnit).toBe("L");
  });

  it("power still integrates to kWh exactly as before", () => {
    const power = classifySeries({ unit: "kW" })!;
    const r = raw([st(-1, 2000)], range(0, 60), power); // 2 kW held for an hour (readings already in W)
    expect(r.signedQty).toBeCloseTo(2, 9);
    expect(r.averageValue).toBeCloseTo(2000, 9);
  });
});

describe("how results are formatted", () => {
  it("totals keep their unit and enough digits", () => {
    expect(formatQty(300, "L", "en-US")).toBe("300.0 L");
    expect(formatQty(2.755, "kWh", "en-US")).toBe("2.76 kWh");
    expect(formatQty(0.0123, "kWh", "en-US")).toBe("0.012 kWh");
    expect(formatQty(5, "", "en-US")).toBe("5.00");
  });

  it("levels and flows use as many decimals as are useful", () => {
    expect(formatValue(21.34, DEG, "en-US")).toBe(`21.3 ${DEG}`);
    expect(formatValue(7.256, "L/min", "en-US")).toBe("7.26 L/min");
    expect(formatValue(1234.5, "ppm", "en-US")).toBe("1,235 ppm");
    expect(formatValue(0.5, "%", "en-US")).toBe("0.5 %");
  });

  it("the average is shown per kind: kW / W for energy, the unit otherwise", () => {
    const power = classifySeries({ unit: "W" })!;
    expect(formatAverage(power, 2440, "en-US")).toBe("2.44 kW");
    expect(formatAverage(power, 85, "en-US")).toBe("85 W");
    expect(formatAverage(FLOW, 7.25, "en-US")).toBe("7.25 L/min");
    expect(formatAverage(TEMP, 21.5, "en-US")).toBe(`21.5 ${DEG}`);
    const water = classifySeries({ unit: "L", stateClass: "total_increasing" })!;
    expect(formatAverage(water, 12.5, "en-US")).toBe("12.5 L/h");
    const kwh = classifySeries({ unit: "kWh", stateClass: "total_increasing" })!;
    expect(formatAverage(kwh, 1200, "en-US")).toBe("1.20 kW");
  });

  it("the average has a name that fits its kind", () => {
    expect(averageLabel(classifySeries({ unit: "W" })!)).toBe("Average power");
    expect(averageLabel(FLOW)).toBe("Average flow");
    expect(averageLabel(TEMP)).toBe("Average");
    expect(averageLabel(classifySeries({ unit: "L", stateClass: "total" })!)).toBe("Average per hour");
    expect(averageLabel(classifySeries({ unit: "kWh", stateClass: "total" })!)).toBe("Average power");
  });
});


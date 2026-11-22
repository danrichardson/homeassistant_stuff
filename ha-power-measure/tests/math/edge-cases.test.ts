import { describe, expect, it } from "vitest";
import { buildQuantityResult, pickBestResult } from "../../src/data/coverage";
import type { MeanBin, ValueState } from "../../src/data/types";
import { checkRate, estimateCost } from "../../src/math/cost";
import { integrateStates, sortAndDedupe } from "../../src/math/integrate";
import { integrateMeanBins } from "../../src/math/integrate-statistics";
import { isSupportedPowerUnit, parseValue, unitFactor, POWER_INFO } from "../../src/math/units";

// Brief section 9.2.

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 19, 11, 0, 0);
const EPS = 1e-9;

const rawResult = (states: ValueState[], startMs: number, endMs: number) =>
  buildQuantityResult({ startMs, endMs }, integrateStates(states, { startMs, endMs }), "raw", POWER_INFO);
const statsResult = (bins: MeanBin[], startMs: number, endMs: number) =>
  buildQuantityResult({ startMs, endMs }, integrateMeanBins(bins, { startMs, endMs }), "statistics_5minute", POWER_INFO);
const bin = (startMs: number, lenMs: number, meanValue: number | null): MeanBin => ({
  startMs,
  endMs: startMs + lenMs,
  meanValue,
  source: "statistics_5minute",
});

describe("anchors", () => {
  it("anchor exactly at A equals anchor before A (same value held)", () => {
    const atA = rawResult([{ timeMs: T0, value: 1000 }], T0, T0 + HOUR);
    const before = rawResult([{ timeMs: T0 - 5 * HOUR, value: 1000 }], T0, T0 + HOUR);
    expect(atA.signedQty).toBeCloseTo(before.signedQty as number, 12);
    expect(before.coverageRatio).toBe(1);
  });

  it("selection starting inside a sample interval uses the held value from A", () => {
    const r = rawResult(
      [
        { timeMs: T0, value: 1000 },
        { timeMs: T0 + 30 * MIN, value: 3000 },
      ],
      T0 + 10 * MIN,
      T0 + 40 * MIN,
    );
    // 20 min @1 kW + 10 min @3 kW = 1/3 + 0.5
    expect(r.signedQty).toBeCloseTo(1 / 3 + 0.5, 9);
  });

  it("does not invent a value before the earliest known state", () => {
    const r = rawResult([{ timeMs: T0 + 30 * MIN, value: 2000 }], T0, T0 + HOUR);
    expect(r.coverageRatio).toBeCloseTo(0.5, 12);
    expect(r.signedQty).toBeCloseTo(1, 9);
  });

  it("a long unchanging state stays valid (no universal staleness timeout)", () => {
    const r = rawResult([{ timeMs: T0 - 40 * HOUR, value: 150 }], T0, T0 + 12 * HOUR);
    expect(r.coverageRatio).toBe(1);
    expect(r.signedQty).toBeCloseTo(1.8, 9);
  });
});

describe("ordering and duplicates", () => {
  it("handles unordered input", () => {
    const r = rawResult(
      [
        { timeMs: T0 + 10 * MIN, value: 2400 },
        { timeMs: T0, value: 600 },
      ],
      T0,
      T0 + 50 * MIN,
    );
    expect(Math.abs((r.signedQty as number) - 1.7)).toBeLessThan(EPS);
  });

  it("duplicate timestamps: the LAST entry wins, deterministically", () => {
    const states: ValueState[] = [
      { timeMs: T0, value: 111 },
      { timeMs: T0, value: 1000 },
    ];
    expect(sortAndDedupe(states)).toEqual([{ timeMs: T0, value: 1000 }]);
    expect(rawResult(states, T0, T0 + HOUR).signedQty).toBeCloseTo(1, 12);
  });

  it("empty input yields unavailable, never 0 kWh", () => {
    const r = rawResult([], T0, T0 + HOUR);
    expect(r.quality).toBe("unavailable");
    expect(r.signedQty).toBeNull();
    expect(r.consumptionQty).toBeNull();
    expect(r.averageValue).toBeNull();
    expect(r.coverageRatio).toBe(0);
    expect(r.source).toBeNull();
  });

  it("only-null input yields unavailable (unknown is not zero)", () => {
    const r = rawResult([{ timeMs: T0, value: null }], T0, T0 + HOUR);
    expect(r.quality).toBe("unavailable");
    expect(r.signedQty).toBeNull();
  });

  it("drops non-finite timestamps", () => {
    const out = sortAndDedupe([
      { timeMs: Number.NaN, value: 5 },
      { timeMs: T0, value: 1 },
    ]);
    expect(out).toHaveLength(1);
  });

  it("rejects an invalid or zero-length range", () => {
    expect(() => integrateStates([], { startMs: T0, endMs: T0 })).toThrow(RangeError);
    expect(() => integrateStates([], { startMs: T0 + 1, endMs: T0 })).toThrow(RangeError);
    expect(() => integrateStates([], { startMs: Number.NaN, endMs: T0 })).toThrow(RangeError);
  });
});

describe("value parsing and units", () => {
  const W = unitFactor("W") as number;
  it("distinguishes numeric zero, string '0', unknown and unavailable", () => {
    expect(parseValue(0, W)).toBe(0);
    expect(parseValue("0", W)).toBe(0);
    expect(parseValue("unknown", W)).toBeNull();
    expect(parseValue("unavailable", W)).toBeNull();
    expect(parseValue("", W)).toBeNull();
    expect(parseValue("  ", W)).toBeNull();
    expect(parseValue(null, W)).toBeNull();
    expect(parseValue(undefined, W)).toBeNull();
  });

  it("rejects things Number() would happily accept", () => {
    expect(parseValue("0x10", W)).toBeNull();
    expect(parseValue("Infinity", W)).toBeNull();
    expect(parseValue("NaN", W)).toBeNull();
    expect(parseValue(Number.POSITIVE_INFINITY, W)).toBeNull();
    expect(parseValue("1,5", W)).toBeNull();
  });

  it("parses decimals, signs and exponents", () => {
    expect(parseValue("685.8", W)).toBe(685.8);
    expect(parseValue("-1000", W)).toBe(-1000);
    expect(parseValue("1e3", W)).toBe(1000);
    expect(parseValue(".5", W)).toBe(0.5);
  });

  it("converts kW to W and rejects unsupported units", () => {
    expect(parseValue("2.4", unitFactor("kW") as number)).toBe(2400);
    expect(isSupportedPowerUnit("W")).toBe(true);
    expect(isSupportedPowerUnit("kW")).toBe(true);
    expect(isSupportedPowerUnit("\u00B0C")).toBe(false);
    expect(isSupportedPowerUnit("%")).toBe(false);
    expect(isSupportedPowerUnit("kWh")).toBe(false);
    expect(isSupportedPowerUnit(undefined)).toBe(false);
    expect(unitFactor("degC")).toBeNull();
  });
});

describe("negative power", () => {
  it("-1000 W for 15 min is signed -0.25 kWh and is NOT advertised as consumption", () => {
    const r = rawResult([{ timeMs: T0, value: -1000 }], T0, T0 + 15 * MIN);
    expect(r.signedQty).toBeCloseTo(-0.25, 9);
    expect(r.consumptionQty).toBeNull();
    expect(r.warnings.join(" ")).toMatch(/Negative readings/);
  });

  it("mixed sign is net signed energy with no consumption claim", () => {
    const r = rawResult(
      [
        { timeMs: T0, value: 1000 },
        { timeMs: T0 + 30 * MIN, value: -1000 },
      ],
      T0,
      T0 + HOUR,
    );
    expect(r.signedQty).toBeCloseTo(0, 12);
    expect(r.consumptionQty).toBeNull();
  });

  it("a negative reading OUTSIDE the selected range does not taint consumption", () => {
    const r = rawResult(
      [
        { timeMs: T0 - HOUR, value: -500 },
        { timeMs: T0, value: 1000 },
      ],
      T0,
      T0 + HOUR,
    );
    expect(r.consumptionQty).toBeCloseTo(1, 12);
  });

  it("never produces -0", () => {
    const r = rawResult([{ timeMs: T0, value: -0 }], T0, T0 + HOUR);
    expect(Object.is(r.signedQty, -0)).toBe(false);
  });
});

describe("adjacency and clipping", () => {
  const states: ValueState[] = [
    { timeMs: T0 - HOUR, value: 700 },
    { timeMs: T0 + 17 * MIN, value: 2300 },
    { timeMs: T0 + 41 * MIN + 123, value: 90 },
  ];

  it("[A,B) + [B,C) equals [A,C) exactly, no double count at B", () => {
    const A = T0;
    const B = T0 + 25 * MIN + 777;
    const C = T0 + 2 * HOUR;
    const left = rawResult(states, A, B);
    const right = rawResult(states, B, C);
    const whole = rawResult(states, A, C);
    expect((left.signedQty as number) + (right.signedQty as number)).toBeCloseTo(
      whole.signedQty as number,
      9,
    );
  });

  it("raw adjacency holds for statistics bins too, with partial bins at the split", () => {
    const bins = Array.from({ length: 12 }, (_, i) => bin(T0 + i * 5 * MIN, 5 * MIN, 500 + i * 100));
    const A = T0;
    const B = T0 + 22 * MIN + 500; // mid-bin split
    const C = T0 + HOUR;
    const sum =
      (statsResult(bins, A, B).signedQty as number) + (statsResult(bins, B, C).signedQty as number);
    expect(sum).toBeCloseTo(statsResult(bins, A, C).signedQty as number, 9);
  });

  it("clips a partial bin with millisecond precision", () => {
    const r = statsResult([bin(T0, 5 * MIN, 1200)], T0 + 1, T0 + 5 * MIN);
    // (300000 - 1) ms at 1200 W
    expect(r.signedQty).toBeCloseTo((1200 * (5 * MIN - 1)) / 3_600_000_000, 12);
  });
});

describe("statistics bins", () => {
  it("a missing bin between known bins is bridged by interpolation, not counted as 0 W", () => {
    const bins = [bin(T0, 5 * MIN, 1200), bin(T0 + 10 * MIN, 5 * MIN, 1200)]; // 5-10 missing
    const r = statsResult(bins, T0, T0 + 15 * MIN);
    expect(r.coverageRatio).toBe(1);
    expect(r.filledSeconds).toBe(300);
    expect(r.quality).toBe("estimated");
    expect(r.reliable).toBe(false); // a third of the range was bridged
    expect(r.signedQty).toBeCloseTo(0.3, 9); // 15 min at 1.2 kW, NOT 0.2 (a zero-filled gap)
    expect(r.gaps).toEqual([{ startMs: T0 + 5 * MIN, endMs: T0 + 10 * MIN }]);
  });

  it("a null mean is uncovered, not substituted", () => {
    const r = statsResult([bin(T0, 5 * MIN, null)], T0, T0 + 5 * MIN);
    expect(r.quality).toBe("unavailable");
    expect(r.signedQty).toBeNull();
  });

  it("overlapping (corrupt) bins are not double counted", () => {
    const r = statsResult(
      [bin(T0, 10 * MIN, 1000), bin(T0 + 5 * MIN, 10 * MIN, 5000)],
      T0,
      T0 + 15 * MIN,
    );
    // first bin owns 0-10 @1000 W, second only contributes its un-claimed 10-15 @5000 W
    expect(r.signedQty).toBeCloseTo((1000 * 10) / 60 / 1000 + (5000 * 5) / 60 / 1000, 9);
    expect(r.coverageRatio).toBe(1);
  });

  it("zero-length and inverted bins are ignored", () => {
    const r = statsResult(
      [
        { startMs: T0, endMs: T0, meanValue: 9999, source: "statistics_5minute" },
        { startMs: T0 + 10, endMs: T0, meanValue: 9999, source: "statistics_5minute" },
      ],
      T0,
      T0 + 5 * MIN,
    );
    expect(r.quality).toBe("unavailable");
  });
});

describe("time zones", () => {
  it("DST fall-back: UTC math counts the repeated hour (4 h elapsed, not 3)", () => {
    // America/Los_Angeles, 2026-11-01: 00:30 PDT (07:30Z) -> 03:30 PST (11:30Z).
    const a = Date.UTC(2026, 10, 1, 7, 30);
    const b = Date.UTC(2026, 10, 1, 11, 30);
    const r = rawResult([{ timeMs: a, value: 1000 }], a, b);
    expect(r.durationSeconds).toBe(4 * 3600);
    expect(r.signedQty).toBeCloseTo(4, 12);
  });
});

describe("source selection", () => {
  const full = (source: "raw" | "statistics_5minute" | "statistics_hour", kwhW: number) => {
    const range = { startMs: T0, endMs: T0 + HOUR };
    if (source === "raw") return rawResult([{ timeMs: T0, value: kwhW }], range.startMs, range.endMs);
    return buildQuantityResult(
      range,
      integrateMeanBins(
        [{ startMs: T0, endMs: T0 + HOUR, meanValue: kwhW, source }],
        range,
      ),
      source,
      POWER_INFO,
    );
  };

  it("prefers the finest source when several fully cover the range", () => {
    const best = pickBestResult([
      full("statistics_hour", 1500),
      full("statistics_5minute", 1400),
      full("raw", 1000),
    ]);
    expect(best?.source).toBe("raw");
  });

  it("prefers full coverage over a finer-but-partial source", () => {
    const partialRaw = rawResult([{ timeMs: T0 + 30 * MIN, value: 1000 }], T0, T0 + HOUR);
    const best = pickBestResult([partialRaw, full("statistics_5minute", 1000)]);
    expect(best?.source).toBe("statistics_5minute");
  });

  it("with no full source, picks greatest coverage and ties go to the finer source", () => {
    // construct two partial results for the same hour
    const rawPartial = rawResult([{ timeMs: T0, value: 1000 }, { timeMs: T0 + 20 * MIN, value: null }], T0, T0 + HOUR);
    const statsPartial = statsResult([bin(T0, 5 * MIN, 1000), bin(T0 + 5 * MIN, 5 * MIN, 1000), bin(T0 + 10 * MIN, 5 * MIN, 1000), bin(T0 + 15 * MIN, 5 * MIN, 1000)], T0, T0 + HOUR);
    expect(rawPartial.coverageRatio).toBeCloseTo(1 / 3, 12);
    expect(statsPartial.coverageRatio).toBeCloseTo(1 / 3, 12);
    expect(pickBestResult([statsPartial, rawPartial])?.source).toBe("raw");
  });

  it("hourly full coverage never beats partial finer data (it cannot show a gap)", () => {
    const partialRaw = rawResult([{ timeMs: T0, value: 1000 }, { timeMs: T0 + 30 * MIN, value: null }], T0, T0 + HOUR);
    expect(pickBestResult([partialRaw, full("statistics_hour", 1500)])?.source).toBe("raw");
  });

  it("hourly is used when it is the only usable source", () => {
    const none = rawResult([], T0, T0 + HOUR);
    expect(pickBestResult([none, full("statistics_hour", 1500)])?.source).toBe("statistics_hour");
  });

  it("does not choose by the numerically largest kWh", () => {
    const high = full("statistics_hour", 99_000);
    const low = full("raw", 100);
    expect(pickBestResult([high, low])?.source).toBe("raw");
  });

  it("unavailable results lose to anything usable and an all-unavailable list returns one", () => {
    const none = rawResult([], T0, T0 + HOUR);
    expect(pickBestResult([none, full("statistics_hour", 1)])?.source).toBe("statistics_hour");
    expect(pickBestResult([none])?.quality).toBe("unavailable");
    expect(pickBestResult([])).toBeNull();
  });
});

describe("cost", () => {
  it("omits cost when no rate is configured", () => {
    expect(checkRate(undefined)).toBeNull();
    expect(estimateCost(1.8, null)).toBeNull();
  });

  it("flags an invalid rate instead of rendering an untrustworthy cost", () => {
    expect(checkRate(-1)).toMatchObject({ ok: false });
    expect(checkRate(Number.NaN)).toMatchObject({ ok: false });
    expect(checkRate(Number.POSITIVE_INFINITY)).toMatchObject({ ok: false });
    expect(checkRate("0.15")).toMatchObject({ ok: false });
    expect(checkRate(0.15)).toEqual({ ok: true, rate: 0.15 });
    expect(checkRate(0)).toEqual({ ok: true, rate: 0 });
  });

  it("returns null cost for unusable inputs, including no-data energy", () => {
    expect(estimateCost(null, 0.15)).toBeNull();
    expect(estimateCost(Number.NaN, 0.15)).toBeNull();
    expect(estimateCost(1, -0.1)).toBeNull();
    expect(estimateCost(0, 0.15)).toBe(0);
  });
});

describe("independence from the chart", () => {
  it("result depends only on the supplied states and range", () => {
    const states: ValueState[] = [
      { timeMs: T0, value: 700 },
      { timeMs: T0 + 20 * MIN, value: 2400 },
    ];
    const a = rawResult(states, T0, T0 + HOUR);
    const b = rawResult([...states].reverse(), T0, T0 + HOUR);
    expect(a.signedQty).toBe(b.signedQty);
  });
});

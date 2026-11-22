import { describe, expect, it } from "vitest";
import { buildCounterResult } from "../../src/data/coverage";
import { measureRange } from "../../src/data/measure";
import type { ValueState } from "../../src/data/types";
import { counterTierEnergy, integrateCounter } from "../../src/math/counter";
import { integrateStates } from "../../src/math/integrate";
import { parseTou, splitByTier } from "../../src/math/tou";
import { classifySeries } from "../../src/math/units";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 19, 10, 0);
const at = (min: number): number => T0 + min * MIN;
const st = (min: number, value: number | null): ValueState => ({ timeMs: at(min), value });
const KWH = classifySeries({ unit: "kWh", stateClass: "total_increasing" })!;
const hour = { startMs: T0, endMs: T0 + HOUR };

describe("the increase of a counter over a range", () => {
  it("is the difference between the two ends, interpolated between readings", () => {
    // 100 kWh at 10:00, +1 kWh every 10 minutes
    const states = [0, 1, 2, 3, 4, 5, 6].map((i) => st(i * 10, 100 + i));
    const c = integrateCounter(states, hour, { resetOnDecrease: true });
    expect(c.delta).toBeCloseTo(6, 9);
    expect(c.unfilledMs).toBe(0);
    expect(c.coveredMs).toBe(HOUR);
    // 10:05 to 10:35: half of the first interval, 2 full ones, half of the 4th
    const mid = integrateCounter(states, { startMs: at(5), endMs: at(35) }, { resetOnDecrease: true });
    expect(mid.delta).toBeCloseTo(0.5 + 1 + 1 + 0.5, 9);
  });

  it("holds after the last reading (a sensor that reports only on change)", () => {
    const c = integrateCounter([st(0, 10), st(20, 12)], hour, { resetOnDecrease: true });
    expect(c.delta).toBeCloseTo(2, 9); // nothing more after 10:20
    expect(c.unfilledMs).toBe(0);
  });

  it("a reset (HA total_increasing) is counted as a restart from zero", () => {
    // 10 -> 10.5 -> reset to 0.2 -> 0.7: increases 0.5, 0.2 (since the reset), 0.5
    const states = [st(0, 10), st(15, 10.5), st(30, 0.2), st(45, 0.7), st(59, 0.7)];
    const c = integrateCounter(states, hour, { resetOnDecrease: true });
    expect(c.resets).toBe(1);
    expect(c.delta).toBeCloseTo(0.5 + 0.2 + 0.5, 9);
    expect(c.hasDecrease).toBe(false);
  });

  it("a plain `total` that goes down is a real negative change, flagged", () => {
    const c = integrateCounter([st(0, 10), st(30, 8), st(59, 9)], hour, { resetOnDecrease: false });
    expect(c.delta).toBeCloseTo(-1, 9);
    expect(c.hasDecrease).toBe(true);
    expect(c.resets).toBe(0);
  });

  it("a hole between two readings is bridged and reported as filled", () => {
    const states = [st(0, 10), st(10, 11), st(20, null), st(40, 13), st(59, 14)];
    const c = integrateCounter(states, hour, { resetOnDecrease: true });
    expect(c.filledMs).toBe(20 * MIN); // unavailable from 10:20, back at 10:40
    expect(c.unfilledMs).toBe(0);
    expect(c.delta).toBeCloseTo(4, 9); // 14 - 10, hole or not
    expect(c.coveredMs + c.filledMs).toBe(c.knownTo - c.knownFrom);
  });

  it("time before the first reading stays unknown (never counted as zero increase)", () => {
    const c = integrateCounter([st(20, 5), st(40, 6)], hour, { resetOnDecrease: true });
    expect(c.knownFrom).toBe(at(20));
    expect(c.unfilledMs).toBe(20 * MIN); // 10:00-10:20
    expect(c.unfilledGaps).toEqual([{ startMs: at(0), endMs: at(20) }]);
    expect(c.delta).toBeCloseTo(1, 9);
  });

  it("an unavailable stretch running to the end of the range ends what is known", () => {
    const c = integrateCounter([st(0, 5), st(30, 6), st(40, null)], hour, { resetOnDecrease: true });
    expect(c.knownTo).toBe(at(40));
    expect(c.unfilledMs).toBe(20 * MIN);
    expect(c.delta).toBeCloseTo(1, 9);
  });

  it("no usable reading at all: nothing is known and there is no delta to trust", () => {
    expect(integrateCounter([], hour, { resetOnDecrease: true }).contributors).toBe(0);
    expect(integrateCounter([st(0, null), st(30, null)], hour, { resetOnDecrease: true }).contributors).toBe(0);
    const r = buildCounterResult(hour, integrateCounter([], hour, { resetOnDecrease: true }), KWH);
    expect(r.quality).toBe("unavailable");
    expect(r.signedQty).toBeNull();
  });

  it("the reading that closes the last interval is used, so a counter reporting every minute loses nothing", () => {
    // 1, 2 at 10:30, then 5 at 11:30: the second half of that long interval is not ours, the first half is
    const c = integrateCounter([st(0, 1), st(30, 2), st(90, 5)], hour, { resetOnDecrease: true });
    expect(c.delta).toBeCloseTo(1 + 1.5, 9); // 1 up to 10:30, then half of the 3 that accrued 10:30-11:30
  });

  it("matches integrating the power it was made from (a counter fed by a constant 2 kW)", () => {
    const power = [{ timeMs: at(-5), value: 2000 }];
    const counter = Array.from({ length: 70 }, (_, i) => st(i - 5, 500 + (2 * (i * MIN)) / HOUR)); // 2 kWh per hour
    const fromPower = integrateStates(power, hour).valueMs / 3_600_000_000;
    const fromCounter = integrateCounter(counter, hour, { resetOnDecrease: true }).delta;
    expect(fromCounter).toBeCloseTo(fromPower, 9);
    expect(fromCounter).toBeCloseTo(2, 9);
  });
});

describe("a counter as a result", () => {
  it("carries the increase, the mean rate (watts for energy), and says about resets", () => {
    const states = [st(0, 10), st(15, 10.5), st(30, 0.2), st(45, 0.7), st(59, 0.7)];
    const r = buildCounterResult(hour, integrateCounter(states, hour, { resetOnDecrease: true }), KWH);
    expect(r.info.kind).toBe("counter");
    expect(r.signedQty).toBeCloseTo(1.2, 9);
    expect(r.consumptionQty).toBeCloseTo(1.2, 9);
    expect(r.averageValue).toBeCloseTo(1200, 6); // 1.2 kWh over the hour is 1,200 W
    expect(r.quality).toBe("complete"); // the last reading holds to the end of the range
  });

  it("a complete counter result is raw 'complete', with a note about the reset", () => {
    const states = [st(0, 10), st(30, 0.5), st(59, 1)];
    const r = buildCounterResult(hour, integrateCounter(states, hour, { resetOnDecrease: true }), KWH);
    expect(r.quality).toBe("complete");
    expect(r.source).toBe("raw");
    expect(r.reliable).toBe(true);
    expect(r.warnings.join(" ")).toMatch(/reset once/);
  });

  it("a counter with a lot of bridged time is rough (not reliable)", () => {
    const states = [st(0, 10), st(5, 10.1), st(6, null), st(50, 14), st(59, 14.2)];
    const r = buildCounterResult(hour, integrateCounter(states, hour, { resetOnDecrease: true }), KWH);
    expect(r.reliable).toBe(false);
    expect(r.warnings.join(" ")).toMatch(/rough estimate/);
    expect(r.signedQty).toBeCloseTo(4.2, 9);
  });

  it("goes through measureRange without touching statistics, and a failed history is an error", async () => {
    const calls: string[] = [];
    const states = [st(0, 100), st(30, 101), st(59, 102)];
    const out = await measureRange(hour, {
      info: KWH,
      resetOnDecrease: true,
      getRaw: async () => {
        calls.push("raw");
        return states;
      },
      getBins: async () => {
        calls.push("bins");
        return [];
      },
    });
    expect(calls).toEqual(["raw"]);
    expect(out.best.signedQty).toBeCloseTo(2, 9);
    expect(out.tried).toHaveLength(1);
    await expect(
      measureRange(hour, { info: KWH, getRaw: async () => { throw new Error("down"); }, getBins: async () => [] }),
    ).rejects.toThrow("down");
  });

  it("energy counters are split by time-of-use tier; other counters are not", async () => {
    const sched = parseTou({
      tiers: { off: { rate: 0.1 }, peak: { rate: 0.5 } },
      periods: [{ tier: "peak", from: "10:30", to: "11:00" }],
    });
    const spans = splitByTier(hour, sched, () => 0); // UTC wall time
    // 100 -> 103 by 10:30 (off), then 103 -> 105.9 by 10:59 (peak); held after that
    const states = [st(0, 100), st(30, 103), st(59, 105.9)];
    const core = integrateCounter(states, { startMs: at(0), endMs: at(60) }, { resetOnDecrease: true });
    const tiers = counterTierEnergy(core, spans);
    expect(tiers.find((t) => t.tier === "off")!.kwh).toBeCloseTo(3, 9);
    expect(tiers.find((t) => t.tier === "peak")!.kwh).toBeCloseTo(2.9, 9);
    const r = buildCounterResult(hour, core, KWH, spans);
    expect(r.tiers!.reduce((t, x) => t + x.kwh, 0)).toBeCloseTo(5.9, 9);
    const water = classifySeries({ unit: "L", stateClass: "total_increasing" })!;
    expect(buildCounterResult(hour, core, water, spans).tiers).toBeUndefined();
  });
});

describe("sub-second and unsorted input", () => {
  it("sorts, de-duplicates and ignores a non-finite value", () => {
    const states: ValueState[] = [
      { timeMs: at(30), value: 2 },
      { timeMs: at(0), value: 1 },
      { timeMs: at(30) + 0, value: 3 }, // duplicate time: the last one wins
      { timeMs: at(45), value: Number.NaN },
    ];
    const c = integrateCounter(states, hour, { resetOnDecrease: true });
    expect(c.delta).toBeGreaterThan(0);
    expect(Number.isFinite(c.delta)).toBe(true);
    expect(c.knownTo).toBe(at(45)); // the NaN row is "unknown", which ends what is known
  });
});

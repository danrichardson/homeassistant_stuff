import { describe, expect, it } from "vitest";
import { POWER_INFO } from "../../src/math/units";
import { createLatestGuard, measureRange, type MeasureDeps } from "../../src/data/measure";
import type { MeanBin, ValueState } from "../../src/data/types";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 10, 19, 11, 0);
const range = { startMs: T0, endMs: T0 + HOUR };

const binsFull = (value: number, src: "statistics_5minute" | "statistics_hour"): MeanBin[] => {
  const len = src === "statistics_5minute" ? 5 * MIN : HOUR;
  const out: MeanBin[] = [];
  for (let t = T0; t < T0 + HOUR; t += len) {
    out.push({ startMs: t, endMs: t + len, meanValue: value, source: src });
  }
  return out;
};

function deps(opts: {
  raw?: ValueState[] | Error;
  five?: MeanBin[] | Error;
  hour?: MeanBin[] | Error;
}): MeasureDeps & { calls: string[] } {
  const calls: string[] = [];
  const unwrap = <T,>(v: T | Error | undefined, label: string): T => {
    calls.push(label);
    if (v instanceof Error) throw v;
    return (v ?? []) as T;
  };
  return {
    info: POWER_INFO,
    calls,
    getRaw: async () => unwrap(opts.raw, "raw"),
    getBins: async (_r, period) => unwrap(period === "5minute" ? opts.five : opts.hour, period),
  };
}

describe("measureRange source policy", () => {
  it("full raw coverage stops immediately: no statistics queries", async () => {
    const d = deps({ raw: [{ timeMs: T0, value: 1000 }] });
    const { best, tried } = await measureRange(range, d);
    expect(best.source).toBe("raw");
    expect(best.quality).toBe("complete");
    expect(best.signedQty).toBeCloseTo(1, 9);
    expect(tried).toHaveLength(1);
    expect(d.calls).toEqual(["raw"]);
  });

  it("raw missing falls back to 5-minute statistics", async () => {
    const d = deps({ raw: [], five: binsFull(2000, "statistics_5minute") });
    const { best } = await measureRange(range, d);
    expect(best.source).toBe("statistics_5minute");
    expect(best.quality).toBe("estimated");
    expect(best.signedQty).toBeCloseTo(2, 9);
    expect(d.calls).toEqual(["raw", "5minute"]);
  });

  it("falls back to hourly means for older ranges", async () => {
    const d = deps({ raw: [], five: [], hour: binsFull(1500, "statistics_hour") });
    const { best } = await measureRange(range, d);
    expect(best.source).toBe("statistics_hour");
    expect(best.signedQty).toBeCloseTo(1.5, 9);
    expect(d.calls).toEqual(["raw", "5minute", "hour"]);
  });

  it("partial raw + full stats chooses the fully covering stats and reports the choice", async () => {
    const d = deps({
      raw: [{ timeMs: T0 + 30 * MIN, value: 1000 }], // only half covered
      five: binsFull(1000, "statistics_5minute"),
    });
    const { best, tried } = await measureRange(range, d);
    expect(best.source).toBe("statistics_5minute");
    expect(tried.map((r) => r.source)).toEqual(["raw", "statistics_5minute"]);
  });

  it("partial raw is NOT replaced by hourly means that merely hide the gap", async () => {
    const half: ValueState[] = [{ timeMs: T0, value: 1000 }, { timeMs: T0 + 30 * MIN, value: null }];
    const d = deps({ raw: half, five: [], hour: binsFull(1500, "statistics_hour") });
    const { best } = await measureRange(range, d);
    expect(best.source).toBe("raw");
    expect(best.quality).toBe("partial");
    expect(d.calls).not.toContain("hour"); // not even queried
  });

  it("nothing covers it: returns an unavailable result (never 0 kWh)", async () => {
    const { best } = await measureRange(range, deps({ raw: [], five: [], hour: [] }));
    expect(best.quality).toBe("unavailable");
    expect(best.signedQty).toBeNull();
  });

  it("returns the best PARTIAL result when no source is complete", async () => {
    const half: ValueState[] = [{ timeMs: T0, value: 1000 }, { timeMs: T0 + 30 * MIN, value: null }];
    const { best } = await measureRange(range, deps({ raw: half, five: [], hour: [] }));
    expect(best.quality).toBe("partial");
    expect(best.coverageRatio).toBeCloseTo(0.5, 12);
  });

  it("a failing source is skipped; success elsewhere still answers", async () => {
    const d = deps({ raw: new Error("history unavailable"), five: binsFull(600, "statistics_5minute") });
    const { best } = await measureRange(range, d);
    expect(best.source).toBe("statistics_5minute");
  });

  it("throws when every source fails", async () => {
    const e = new Error("down");
    await expect(measureRange(range, deps({ raw: e, five: e, hour: e }))).rejects.toThrow("down");
  });
});

describe("stale-result guard", () => {
  it("only the newest request may apply its result", () => {
    const guard = createLatestGuard();
    const first = guard.next();
    const second = guard.next();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it("a slow older query cannot overwrite a newer one", async () => {
    const guard = createLatestGuard();
    let shown = "";
    const run = async (label: string, delayMs: number): Promise<void> => {
      const token = guard.next();
      await new Promise((r) => setTimeout(r, delayMs));
      if (guard.isCurrent(token)) shown = label;
    };
    await Promise.all([run("slow-old", 30), run("fast-new", 1)]);
    expect(shown).toBe("fast-new");
  });
});

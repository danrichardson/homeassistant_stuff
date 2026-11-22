import { describe, expect, it } from "vitest";
import { POWER_INFO } from "../../src/math/units";
import { buildQuantityResult } from "../../src/data/coverage";
import { integrateStates } from "../../src/math/integrate";
import { parseTou, splitByTier, sumTierEnergy, tierAt, tierEnergy, touCost, type TouSchedule } from "../../src/math/tou";
import { zoneOffsetMs } from "../../src/ui/format";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The shape of Dan's PGE-style schedule: weekday mid-peak 07-17, peak 17-21, everything else off-peak. */
const RAW = {
  tiers: {
    "off-peak": { rate: 0.1073 },
    "mid-peak": { rate: 0.2007 },
    peak: { rate: 0.5185 },
  },
  periods: [
    { tier: "peak", days: "weekdays", from: "17:00", to: "21:00" },
    { tier: "mid-peak", days: "weekdays", from: "07:00", to: "17:00" },
  ],
};
const sched = (): TouSchedule => parseTou(RAW);

/** A fixed zone, UTC-8 all year. */
const PST = (): number => -8 * HOUR;
/** America/Los_Angeles through its 2026 DST changes, spelled out (spring forward Mar 8, fall back Nov 1). */
const LA = (utcMs: number): number => {
  const springForward = Date.UTC(2026, 2, 8, 10, 0); // 02:00 PST
  const fallBack = Date.UTC(2026, 10, 1, 9, 0); // 02:00 PDT
  return utcMs >= springForward && utcMs < fallBack ? -7 * HOUR : -8 * HOUR;
};
// 2026-11-19 is a Thursday. Local (PST) 09:00 = 17:00 UTC.
const localPst = (y: number, mo: number, d: number, h: number, mi = 0): number => Date.UTC(y, mo - 1, d, h + 8, mi);

describe("parsing the tou block", () => {
  it("accepts the schedule and fills in names, colors and defaults", () => {
    const s = sched();
    expect([...s.tiers.keys()]).toEqual(["off-peak", "mid-peak", "peak"]);
    expect(s.defaultTier).toBe("off-peak"); // the first tier listed
    expect(s.tiers.get("peak")).toMatchObject({ name: "peak", rate: 0.5185, color: "#ef4444" });
    expect(s.tiers.get("off-peak")!.color).toBe("#22c55e");
    expect(s.showOnChart).toBe(true);
    expect(s.periods).toHaveLength(2);
  });

  it("rejects what cannot work, with a readable reason", () => {
    expect(() => parseTou(null)).toThrow(/mapping/);
    expect(() => parseTou({})).toThrow(/at least one tier/);
    expect(() => parseTou({ tiers: { a: {} } })).toThrow(/rate/);
    expect(() => parseTou({ tiers: { a: { rate: -1 } } })).toThrow(/rate/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, default: "b" })).toThrow(/not one of the tiers/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, periods: [{ tier: "zz", from: "01:00", to: "02:00" }] })).toThrow(/not one of the tiers/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, periods: [{ tier: "a", from: "25:00", to: "02:00" }] })).toThrow(/valid time/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, periods: [{ tier: "a", from: "5pm", to: "9pm" }] })).toThrow(/17:00/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, periods: [{ tier: "a", from: "05:00", to: "05:00" }] })).toThrow(/same time/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, periods: [{ tier: "a", days: ["funday"], from: "01:00", to: "02:00" }] })).toThrow(/not a day/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, periods: [{ tier: "a", months: [13], from: "01:00", to: "02:00" }] })).toThrow(/months/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, holidays: ["Christmas"] })).toThrow(/not a date/);
    expect(() => parseTou({ tiers: { a: { rate: 0.1 } }, show_on_chart: "yes" })).toThrow(/show_on_chart/);
  });

  it("accepts YAML dates as strings or Date objects, and 24:00 as an end time", () => {
    const s = parseTou({
      tiers: { a: { rate: 0.1 }, b: { rate: 0.2 } },
      holidays: ["2026-12-25", new Date(Date.UTC(2026, 10, 26)), "2026-07-04T00:00:00.000Z"],
      periods: [{ tier: "b", from: "20:00", to: "24:00" }],
    });
    expect([...s.holidays].sort()).toEqual(["2026-07-04", "2026-11-26", "2026-12-25"]);
    expect(s.periods[0]!.toMin).toBe(1440);
  });
});

describe("which tier at which moment", () => {
  const s = sched();
  const at = (y: number, mo: number, d: number, h: number, mi = 0): string => tierAt(s, localPst(y, mo, d, h, mi), PST);

  it("weekday windows, with the start inclusive and the end exclusive", () => {
    expect(at(2026, 11, 19, 3)).toBe("off-peak"); // Thursday 03:00
    expect(at(2026, 11, 19, 6, 59)).toBe("off-peak");
    expect(at(2026, 11, 19, 7)).toBe("mid-peak");
    expect(at(2026, 11, 19, 16, 59)).toBe("mid-peak");
    expect(at(2026, 11, 19, 17)).toBe("peak");
    expect(at(2026, 11, 19, 20, 59)).toBe("peak");
    expect(at(2026, 11, 19, 21)).toBe("off-peak");
  });

  it("weekends are all off-peak", () => {
    expect(at(2026, 11, 21, 18)).toBe("off-peak"); // Saturday 18:00
    expect(at(2026, 11, 22, 12)).toBe("off-peak"); // Sunday noon
  });

  it("a period that wraps midnight is split, each half on its own day", () => {
    const w = parseTou({
      tiers: { day: { rate: 0.3 }, night: { rate: 0.1 } },
      default: "day",
      periods: [{ tier: "night", days: ["fri"], from: "22:00", to: "06:00" }],
    });
    const t = (d: number, h: number): string => tierAt(w, localPst(2026, 11, d, h), PST);
    expect(t(20, 23)).toBe("night"); // Friday 23:00
    expect(t(21, 3)).toBe("day"); // Saturday 03:00: the second half belongs to Saturday, which is not listed
    expect(t(20, 3)).toBe("night"); // Friday 03:00 (the [00:00, 06:00) half of Friday)
    expect(t(20, 12)).toBe("day");
  });

  it("months restrict a period", () => {
    const w = parseTou({
      tiers: { base: { rate: 0.1 }, summer: { rate: 0.4 } },
      periods: [{ tier: "summer", months: [6, 7, 8], from: "12:00", to: "18:00" }],
    });
    expect(tierAt(w, localPst(2026, 7, 15, 13), PST)).toBe("summer");
    expect(tierAt(w, localPst(2026, 11, 19, 13), PST)).toBe("base");
  });

  it("a holiday is the holiday tier all day, even in a peak window", () => {
    const h = parseTou({ ...RAW, holidays: ["2026-11-19"] }); // the Thursday used above
    expect(tierAt(h, localPst(2026, 11, 19, 18), PST)).toBe("off-peak");
    expect(tierAt(h, localPst(2026, 11, 20, 18), PST)).toBe("peak"); // the next day is normal
  });

  it("the first matching period wins when periods overlap", () => {
    const o = parseTou({
      tiers: { a: { rate: 1 }, b: { rate: 2 }, c: { rate: 3 } },
      periods: [
        { tier: "b", from: "10:00", to: "12:00" },
        { tier: "c", from: "09:00", to: "13:00" },
      ],
    });
    expect(tierAt(o, localPst(2026, 11, 19, 11), PST)).toBe("b");
    expect(tierAt(o, localPst(2026, 11, 19, 9, 30), PST)).toBe("c");
    expect(tierAt(o, localPst(2026, 11, 19, 12, 30), PST)).toBe("c");
  });
});

describe("splitting a range into tier spans", () => {
  const s = sched();
  const tiles = (spans: ReturnType<typeof splitByTier>, start: number, end: number): void => {
    expect(spans[0]!.startMs).toBe(start);
    expect(spans[spans.length - 1]!.endMs).toBe(end);
    for (let i = 1; i < spans.length; i++) expect(spans[i]!.startMs).toBe(spans[i - 1]!.endMs);
    for (const sp of spans) expect(sp.endMs).toBeGreaterThan(sp.startMs);
  };

  it("a weekday splits at the exact boundaries", () => {
    const start = localPst(2026, 11, 19, 0);
    const end = localPst(2026, 11, 20, 0);
    const spans = splitByTier({ startMs: start, endMs: end }, s, PST);
    tiles(spans, start, end);
    expect(spans.map((x) => x.tier)).toEqual(["off-peak", "mid-peak", "peak", "off-peak"]);
    expect(spans.map((x) => (x.endMs - x.startMs) / HOUR)).toEqual([7, 10, 4, 3]);
  });

  it("starts and ends in the middle of a tier, to the millisecond", () => {
    const start = localPst(2026, 11, 19, 16, 30) + 1234;
    const end = localPst(2026, 11, 19, 17, 15) + 77;
    const spans = splitByTier({ startMs: start, endMs: end }, s, PST);
    tiles(spans, start, end);
    expect(spans.map((x) => x.tier)).toEqual(["mid-peak", "peak"]);
    expect(spans[0]!.endMs).toBe(localPst(2026, 11, 19, 17));
  });

  it("a range inside one tier is one span", () => {
    const start = localPst(2026, 11, 19, 3);
    const spans = splitByTier({ startMs: start, endMs: start + HOUR }, s, PST);
    expect(spans).toEqual([{ tier: "off-peak", startMs: start, endMs: start + HOUR }]);
  });

  it("a week runs weekday windows on weekdays and off-peak on the weekend", () => {
    const start = localPst(2026, 11, 16, 0); // Monday
    const end = localPst(2026, 11, 23, 0);
    const spans = splitByTier({ startMs: start, endMs: end }, s, PST);
    tiles(spans, start, end);
    const hours = (tier: string): number => spans.filter((x) => x.tier === tier).reduce((t, x) => t + (x.endMs - x.startMs), 0) / HOUR;
    expect(hours("peak")).toBe(5 * 4);
    expect(hours("mid-peak")).toBe(5 * 10);
    expect(hours("off-peak")).toBe(7 * 24 - 5 * 14);
    // Friday evening runs into the weekend: off-peak spans merge across midnight into one
    const fri21 = localPst(2026, 11, 20, 21);
    const sat = spans.find((x) => x.startMs === fri21)!;
    expect(sat.tier).toBe("off-peak");
    expect(sat.endMs).toBe(end); // Friday 21:00 through the weekend to the end of the range (the next Monday 00:00)
  });

  it("DST spring forward: the 23 hour day is tiled exactly, and the windows stay at their wall times", () => {
    // Sunday 2026-03-08 has no weekday windows; use Monday the 9th, and the Friday the 6th across the change
    const start = Date.UTC(2026, 2, 6, 8); // Fri 00:00 PST
    const end = Date.UTC(2026, 2, 10, 7); // Tue 00:00 PDT
    const spans = splitByTier({ startMs: start, endMs: end }, s, LA);
    tiles(spans, start, end);
    // Monday the 9th is already PDT: mid-peak starts at 07:00 PDT = 14:00 UTC
    const mon = spans.find((x) => x.tier === "mid-peak" && x.startMs >= Date.UTC(2026, 2, 9, 0));
    expect(mon!.startMs).toBe(Date.UTC(2026, 2, 9, 14));
    expect(spans.filter((x) => x.tier === "peak")).toHaveLength(2); // Fri and Mon
  });

  it("DST fall back: the 25 hour day is tiled exactly with no double counting", () => {
    const start = Date.UTC(2026, 9, 30, 7); // Fri Oct 30 00:00 PDT
    const end = Date.UTC(2026, 10, 3, 8); // Tue Nov 3 00:00 PST
    const spans = splitByTier({ startMs: start, endMs: end }, s, LA);
    tiles(spans, start, end);
    expect((end - start) / HOUR).toBe(4 * 24 + 1);
    const mon = spans.find((x) => x.tier === "mid-peak" && x.startMs >= Date.UTC(2026, 10, 2, 0));
    expect(mon!.startMs).toBe(Date.UTC(2026, 10, 2, 15)); // 07:00 PST
  });

  it("works with the real Intl zone as well (a window across the change)", () => {
    const offset = (ms: number): number => zoneOffsetMs(ms, "America/Los_Angeles");
    const start = Date.UTC(2026, 10, 1, 0); // before the fall-back instant (09:00 UTC)
    const end = Date.UTC(2026, 10, 1, 20);
    const spans = splitByTier({ startMs: start, endMs: end }, s, offset);
    tiles(spans, start, end);
    expect(spans.every((x) => x.tier === "off-peak")).toBe(true); // Sunday
    expect(spans).toHaveLength(1);
    const week = splitByTier({ startMs: Date.UTC(2026, 10, 2, 0), endMs: Date.UTC(2026, 10, 3, 12) }, s, offset);
    expect(week.find((x) => x.tier === "mid-peak")!.startMs).toBe(Date.UTC(2026, 10, 2, 15)); // Monday 07:00 PST
  });

  it("an empty or reversed range gives no spans", () => {
    expect(splitByTier({ startMs: 5, endMs: 5 }, s, PST)).toEqual([]);
  });
});

describe("energy per tier", () => {
  const s = sched();
  const day = { startMs: localPst(2026, 11, 19, 0), endMs: localPst(2026, 11, 20, 0) };

  it("1 kW all day: each tier gets exactly its hours", () => {
    const core = integrateStates([{ timeMs: day.startMs - HOUR, value: 1000 }], day);
    const tiers = tierEnergy(core.segments, core.filledRamps, splitByTier(day, s, PST));
    const by = Object.fromEntries(tiers.map((t) => [t.tier, t.kwh]));
    expect(by["off-peak"]).toBeCloseTo(10, 9); // 7 h + 3 h
    expect(by["mid-peak"]).toBeCloseTo(10, 9);
    expect(by["peak"]).toBeCloseTo(4, 9);
    expect(tiers.reduce((t, x) => t + x.kwh, 0)).toBeCloseTo(24, 9);
    expect(tiers.find((t) => t.tier === "peak")!.seconds).toBe(4 * 3600);
  });

  it("a level that changes inside a tier is split exactly at the tier edge", () => {
    // 1000 W until 16:30, 3000 W after: the 30 min at 3000 W before 17:00 is mid-peak, the whole peak window is 3000 W
    const states = [
      { timeMs: day.startMs - HOUR, value: 1000 },
      { timeMs: localPst(2026, 11, 19, 16, 30), value: 3000 },
    ];
    const core = integrateStates(states, day);
    const by = Object.fromEntries(tierEnergy(core.segments, core.filledRamps, splitByTier(day, s, PST)).map((t) => [t.tier, t.kwh]));
    expect(by["peak"]).toBeCloseTo(12, 9); // 4 h x 3 kW
    expect(by["mid-peak"]).toBeCloseTo(9.5 + 1.5, 9); // 9.5 h at 1 kW + 0.5 h at 3 kW
    expect(by["off-peak"]).toBeCloseTo(7 + 9, 9); // 00-07 at 1 kW, 21-24 at 3 kW
  });

  it("the tiers add up to the total energy (also with a bridged gap), to rounding", () => {
    const states = [
      { timeMs: day.startMs - HOUR, value: 500 },
      { timeMs: localPst(2026, 11, 19, 16, 0), value: null }, // sensor drops out ...
      { timeMs: localPst(2026, 11, 19, 18, 0), value: 2500 }, // ... and comes back: the gap is bridged by a ramp across 17:00
    ];
    const core = integrateStates(states, day);
    expect(core.filledMs).toBeGreaterThan(0);
    const tiers = tierEnergy(core.segments, core.filledRamps, splitByTier(day, s, PST));
    const result = buildQuantityResult(day, core, "raw", POWER_INFO, splitByTier(day, s, PST));
    expect(tiers.reduce((t, x) => t + x.kwh, 0)).toBeCloseTo(result.signedQty!, 9);
    expect(result.tiers!.reduce((t, x) => t + x.kwh, 0)).toBeCloseTo(result.signedQty!, 9);
    // the ramp 500 -> 2500 W over 16:00-18:00 crosses into peak at 17:00 where it is at 1500 W:
    // peak gets the 17-18 hour of the ramp (1500 -> 2500 W, mean 2000 W) plus 2500 W from 18:00 to 21:00
    expect(result.tiers!.find((t) => t.tier === "peak")!.kwh).toBeCloseTo(2 + 7.5, 9);
  });

  it("unknown (unbridgeable) time is in no tier: nothing is invented", () => {
    const core = integrateStates([{ timeMs: localPst(2026, 11, 19, 12), value: 1000 }], day); // nothing before noon
    const tiers = tierEnergy(core.segments, core.filledRamps, splitByTier(day, s, PST));
    expect(tiers.find((t) => t.tier === "off-peak")!.kwh).toBeCloseTo(3, 9); // 21:00-24:00 only
    expect(tiers.reduce((t, x) => t + x.seconds, 0)).toBe(12 * 3600);
  });

  it("sums per-tier energy over several ranges, keeping first-seen order", () => {
    const a = [{ tier: "peak", kwh: 1, seconds: 10 }, { tier: "off-peak", kwh: 2, seconds: 20 }];
    const b = [{ tier: "off-peak", kwh: 3, seconds: 5 }, { tier: "mid-peak", kwh: 4, seconds: 6 }];
    expect(sumTierEnergy([a, b])).toEqual([
      { tier: "peak", kwh: 1, seconds: 10 },
      { tier: "off-peak", kwh: 5, seconds: 25 },
      { tier: "mid-peak", kwh: 4, seconds: 6 },
    ]);
    expect(sumTierEnergy([undefined, undefined])).toBeUndefined();
  });
});

describe("cost", () => {
  const s = sched();

  it("prices each tier at its own rate and adds them up", () => {
    const cost = touCost(
      [
        { tier: "off-peak", kwh: 10, seconds: 0 },
        { tier: "mid-peak", kwh: 10, seconds: 0 },
        { tier: "peak", kwh: 4, seconds: 0 },
      ],
      s,
    )!;
    expect(cost.total).toBeCloseTo(10 * 0.1073 + 10 * 0.2007 + 4 * 0.5185, 9);
    expect(cost.lines.map((l) => l.tier)).toEqual(["off-peak", "mid-peak", "peak"]);
    expect(cost.lines[2]).toMatchObject({ name: "peak", kwh: 4, rate: 0.5185 });
  });

  it("nothing to price, or an unknown tier, is null (never 0)", () => {
    expect(touCost(undefined, s)).toBeNull();
    expect(touCost([], s)).toBeNull();
    expect(touCost([{ tier: "ghost", kwh: 1, seconds: 1 }], s)).toBeNull();
  });
});

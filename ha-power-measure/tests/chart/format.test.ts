import { describe, expect, it } from "vitest";
import {
  formatAveragePower,
  formatCost,
  formatDuration,
  formatKwh,
  formatQty,
  formatQtyBrief,
  formatRangeLabel,
  formatRangeShort,
  formatStateValue,
  localInputToUtcMs,
  utcMsToLocalInput,
  zoneOffsetMs,
} from "../../src/ui/format";

const LA = "America/Los_Angeles";

describe("time zone conversion (UTC is canonical)", () => {
  it("converts local wall-clock input in the display zone to UTC", () => {
    // Nov 19 2026 is PST (UTC-8): 03:00 local = 11:00Z
    expect(localInputToUtcMs("2026-11-19T03:00", LA)).toBe(Date.UTC(2026, 10, 19, 11, 0));
    expect(localInputToUtcMs("2026-11-19T03:55:30", LA)).toBe(Date.UTC(2026, 10, 19, 11, 55, 30));
  });

  it("round trips through the zone", () => {
    const utc = Date.UTC(2026, 10, 19, 11, 55, 30);
    expect(localInputToUtcMs(utcMsToLocalInput(utc, LA), LA)).toBe(utc);
  });

  it("uses PDT in summer", () => {
    expect(localInputToUtcMs("2026-07-01T12:00", LA)).toBe(Date.UTC(2026, 6, 1, 19, 0));
  });

  it("DST fall-back 2026-11-01: elapsed time is by UTC, not clock labels", () => {
    // 00:30 PDT -> 03:30 PST is four real hours although the clocks differ by three.
    const a = localInputToUtcMs("2026-11-01T00:30", LA)!;
    const b = localInputToUtcMs("2026-11-01T03:30", LA)!;
    expect(b - a).toBe(4 * 3_600_000);
    expect(zoneOffsetMs(a, LA)).toBe(-7 * 3_600_000);
    expect(zoneOffsetMs(b, LA)).toBe(-8 * 3_600_000);
  });

  it("the repeated 01:30 resolves deterministically to the first occurrence", () => {
    const t = localInputToUtcMs("2026-11-01T01:30", LA)!;
    expect(t).toBe(Date.UTC(2026, 10, 1, 8, 30)); // 01:30 PDT
  });

  it("spring-forward: a nonexistent wall time maps to a real instant after the gap", () => {
    const t = localInputToUtcMs("2026-03-08T02:30", LA)!;
    expect(Number.isFinite(t)).toBe(true);
    expect(t).toBeGreaterThanOrEqual(Date.UTC(2026, 2, 8, 10, 0)); // not before 03:00 PDT - 1h gap
  });

  it("rejects malformed input instead of guessing", () => {
    expect(localInputToUtcMs("", LA)).toBeNull();
    expect(localInputToUtcMs("2026-11-19 03:00", LA)).toBeNull(); // naive format not accepted
    expect(localInputToUtcMs("garbage", LA)).toBeNull();
  });
});

describe("formatting", () => {
  it("formats durations by elapsed time", () => {
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(55 * 60)).toBe("55 min");
    expect(formatDuration(3600)).toBe("1 h");
    expect(formatDuration(3900)).toBe("1 h 05 min");
    expect(formatDuration(27 * 3600)).toBe("1 d 3 h");
  });

  it("formats energy, power and cost with sensible precision", () => {
    expect(formatKwh(1.7, "en-US")).toBe("1.70 kWh");
    expect(formatKwh(0.05, "en-US")).toBe("0.05 kWh");
    expect(formatKwh(0.0042, "en-US")).toBe("0.0042 kWh");
    expect(formatKwh(-0.25, "en-US")).toBe("-0.25 kWh");
    expect(formatAveragePower(2127, "en-US")).toBe("2.13 kW");
    expect(formatAveragePower(640, "en-US")).toBe("640 W");
    expect(formatCost(0.27, "USD", "en-US")).toBe("$0.27");
    expect(formatCost(0.0129, "USD", "en-US")).toBe("$0.013");
    expect(formatCost(1.5, "NOTACURRENCY!!", "en-US")).toMatch(/1\.50/);
  });

  it("labels a range, adding dates only when it crosses a day", () => {
    const a = localInputToUtcMs("2026-11-19T03:00", LA)!;
    const b = localInputToUtcMs("2026-11-19T03:55", LA)!;
    expect(formatRangeLabel(a, b, LA, "en-US")).toMatch(/3:00.*3:55/);
    const c = localInputToUtcMs("2026-11-20T00:30", LA)!;
    expect(formatRangeLabel(a, c, LA, "en-US")).toMatch(/Nov 19.*Nov 20/);
  });
});

describe("time zone conversion in a positive-offset zone", () => {
  const BERLIN = "Europe/Berlin";
  it("repeated hour resolves to the first occurrence there too", () => {
    // 2026-10-25: 02:00 CEST -> 01:00 CET, so 02:30 happens twice; first is 00:30Z.
    expect(localInputToUtcMs("2026-10-25T02:30", BERLIN)).toBe(Date.UTC(2026, 9, 25, 0, 30));
  });
  it("ordinary times convert normally", () => {
    expect(localInputToUtcMs("2026-11-19T12:00", BERLIN)).toBe(Date.UTC(2026, 10, 19, 11, 0));
  });
});

describe("current value display", () => {
  it("rounds a long decimal state like HA does", () => {
    expect(formatStateValue("586.693033788111", undefined, "en-US")).toBe("586.7");
    expect(formatStateValue("576.448173924496", 0, "en-US")).toBe("576");
    expect(formatStateValue("699.8", 1, "en-US")).toBe("699.8");
    expect(formatStateValue("1234.5", 1, "en-US")).toBe("1,234.5");
  });
  it("leaves non-numeric states untouched", () => {
    expect(formatStateValue("unavailable", 1, "en-US")).toBe("unavailable");
    expect(formatStateValue("unknown", undefined, "en-US")).toBe("unknown");
    expect(formatStateValue("0x10", undefined, "en-US")).toBe("0x10");
  });
});

describe("formatQtyBrief (the fewest digits that still read right)", () => {
  it("drops a digit where it is not needed and never shows 0.00", () => {
    expect(formatQtyBrief(14.84, "en-US")).toBe("14.8");
    expect(formatQtyBrief(123.45, "en-US")).toBe("123");
    expect(formatQtyBrief(1234.5, "en-US")).toBe("1,235");
    expect(formatQtyBrief(1.2845, "en-US")).toBe("1.28");
    expect(formatQtyBrief(0.2417, "en-US")).toBe("0.242");
    expect(formatQtyBrief(0.0038, "en-US")).toBe("0.0038");
    expect(formatQtyBrief(0, "en-US")).toBe("0");
    expect(formatQtyBrief(-2.5, "en-US")).toBe("-2.5");
  });

  it("is never longer than the normal form", () => {
    for (const v of [0, 0.0038, 0.091, 0.242, 1.28, 9.99, 14.84, 99.9, 123.4, 1234.5, 15.06, 20.17]) {
      expect(formatQtyBrief(v, "en-US").length).toBeLessThanOrEqual(formatQty(v, "", "en-US").length);
    }
  });
});

describe("formatRangeShort", () => {
  it("says the shared AM / PM once, with an ASCII hyphen", () => {
    const start = Date.UTC(2026, 10, 22, 21, 13); // 1:13 PM in Los Angeles (UTC-8 in November)
    const end = Date.UTC(2026, 10, 23, 4, 36); //  8:36 PM
    const out = formatRangeShort(start, end, LA, "en-US");
    expect(out.replace(/\s/g, " ")).toBe("1:13-8:36 PM");
    expect(/^[\x20-\x7e]+$/.test(out.replace(/\s/g, " "))).toBe(true);
  });

  it("keeps both when the ranges end in a different half of the day", () => {
    const start = Date.UTC(2026, 10, 23, 6, 10); // 10:10 PM
    const end = Date.UTC(2026, 10, 23, 9, 5); //   1:05 AM
    expect(formatRangeShort(start, end, LA, "en-US").replace(/\s/g, " ")).toBe("10:10 PM-1:05 AM");
  });

  it("works in a 24 hour locale (no AM / PM to share)", () => {
    const start = Date.UTC(2026, 10, 22, 12, 5);
    const end = Date.UTC(2026, 10, 22, 14, 30);
    expect(formatRangeShort(start, end, "UTC", "de-DE")).toBe("12:05-14:30");
  });
});

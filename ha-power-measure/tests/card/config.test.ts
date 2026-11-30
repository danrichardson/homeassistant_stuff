import { describe, expect, it } from "vitest";
import { DEFAULT_COLORS, parseConfig } from "../../src/card/config";

describe("single-entity form (unchanged behaviour)", () => {
  it("becomes one series with cost on", () => {
    const c = parseConfig({ type: "custom:x", entity: "sensor.power" });
    expect(c.series).toEqual([{ entity: "sensor.power", name: undefined, color: DEFAULT_COLORS[0], cost: true, kind: null }]);
    expect(c.hours).toBe(24);
    expect(c.rate).toBeNull();
    expect(c.currency).toBe("USD");
    expect(c.defaultMode).toBe("measure");
    expect(c.refreshMinutes).toBe(5);
    expect(c.displayAverageMinutes).toBe(1);
    expect(c.strokeWidth).toBe(2);
    expect(c.compact).toBe(false);
    expect(c.fixedHeight).toBe(false);
    expect(c.height).toBeNull();
    expect(c.debug).toBe(false);
  });

  it("rejects a missing or malformed entity", () => {
    expect(() => parseConfig({})).toThrow(/entity/);
    expect(() => parseConfig({ entity: "power" })).toThrow(/entity/);
    expect(() => parseConfig({ entity: "Sensor.Power" })).toThrow(/entity/);
    expect(() => parseConfig(null)).toThrow();
  });
});

describe("series form", () => {
  const four = [
    { entity: "sensor.solar", name: "Solar Input", color: "#f59e0b" },
    { entity: "sensor.grid_to_ac", name: "Power Draw", color: "#14b8a6" },
    { entity: "sensor.inverter", name: "Inverter Output" },
    { entity: "sensor.grid_use", name: "Grid Use", color: "#7dd3fc", cost: true },
  ];

  it("keeps order, names and colors; cost is off unless asked for", () => {
    const c = parseConfig({ series: four });
    expect(c.series.map((s) => s.entity)).toEqual(["sensor.solar", "sensor.grid_to_ac", "sensor.inverter", "sensor.grid_use"]);
    expect(c.series.map((s) => s.name)).toEqual(["Solar Input", "Power Draw", "Inverter Output", "Grid Use"]);
    expect(c.series.map((s) => s.cost)).toEqual([false, false, false, true]);
    expect(c.series[0]!.color).toBe("#f59e0b");
    expect(c.series[2]!.color).toBe(DEFAULT_COLORS[2]); // default palette by position
  });

  it("rejects both forms together, empty lists, duplicates and bad items", () => {
    expect(() => parseConfig({ entity: "sensor.a", series: four })).toThrow(/either/);
    expect(() => parseConfig({ series: [] })).toThrow(/non-empty/);
    expect(() => parseConfig({ series: "sensor.a" })).toThrow(/non-empty/);
    expect(() => parseConfig({ series: [{ entity: "sensor.a" }, { entity: "sensor.a" }] })).toThrow(/twice/);
    expect(() => parseConfig({ series: [{ entity: "bad" }] })).toThrow(/series 1/);
    expect(() => parseConfig({ series: [{ entity: "sensor.a", color: "" }] })).toThrow(/color/);
    expect(() => parseConfig({ series: [{ entity: "sensor.a", cost: "yes" }] })).toThrow(/cost/);
    expect(() => parseConfig({ series: [{ entity: "sensor.a", name: 5 }] })).toThrow(/name/);
    expect(() => parseConfig({ series: [null] })).toThrow(/mapping/);
  });

  it("caps the number of series", () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ entity: `sensor.s${i}` }));
    expect(() => parseConfig({ series: nine })).toThrow(/at most 8/);
    expect(parseConfig({ series: nine.slice(0, 8) }).series).toHaveLength(8);
  });
});

describe("options", () => {
  const base = { entity: "sensor.p" };

  it("validates hours", () => {
    expect(parseConfig({ ...base, hours: 6 }).hours).toBe(6);
    expect(() => parseConfig({ ...base, hours: 0 })).toThrow(/hours/);
    expect(() => parseConfig({ ...base, hours: -3 })).toThrow(/hours/);
    expect(() => parseConfig({ ...base, hours: 169 })).toThrow(/hours/);
    expect(() => parseConfig({ ...base, hours: "24" })).toThrow(/hours/);
  });

  it("validates refresh, display averaging and stroke width", () => {
    expect(parseConfig({ ...base, refresh_minutes: 0 }).refreshMinutes).toBe(0);
    expect(parseConfig({ ...base, refresh_minutes: 1 }).refreshMinutes).toBe(1);
    expect(() => parseConfig({ ...base, refresh_minutes: -1 })).toThrow(/refresh_minutes/);
    expect(parseConfig({ ...base, display_average_minutes: 5 }).displayAverageMinutes).toBe(5);
    expect(() => parseConfig({ ...base, display_average_minutes: 0 })).toThrow(/display_average_minutes/);
    expect(() => parseConfig({ ...base, display_average_minutes: 61 })).toThrow(/display_average_minutes/);
    expect(parseConfig({ ...base, stroke_width: 1 }).strokeWidth).toBe(1);
    expect(() => parseConfig({ ...base, stroke_width: 20 })).toThrow(/stroke_width/);
  });

  it("compact is off unless asked for, and the chart height is optional", () => {
    expect(parseConfig({ ...base, compact: true }).compact).toBe(true);
    expect(parseConfig({ ...base, compact: false }).compact).toBe(false);
    expect(() => parseConfig({ ...base, compact: "yes" })).toThrow(/compact/);
    expect(() => parseConfig({ ...base, compact: 1 })).toThrow(/compact/);
    // a fixed height (the one-line result) is a choice within compact mode; a compact card expands by default
    expect(parseConfig({ ...base, compact: true }).fixedHeight).toBe(false);
    expect(parseConfig({ ...base, compact: true, fixed_height: true }).fixedHeight).toBe(true);
    expect(parseConfig({ ...base, fixed_height: true }).fixedHeight).toBe(false); // means nothing on the full card
    expect(() => parseConfig({ ...base, compact: true, fixed_height: "yes" })).toThrow(/fixed_height/);
    expect(parseConfig({ ...base, height: 200 }).height).toBe(200);
    expect(parseConfig({ ...base, height: 199.6 }).height).toBe(200);
    expect(parseConfig({ ...base, compact: true }).height).toBeNull(); // the card supplies the compact height
    expect(() => parseConfig({ ...base, height: 50 })).toThrow(/height/);
    expect(() => parseConfig({ ...base, height: 2000 })).toThrow(/height/);
    expect(() => parseConfig({ ...base, height: "200" })).toThrow(/height/);
  });

  it("a bad tariff does not break the card; it is carried as an error to display", () => {
    expect(parseConfig({ ...base, cost_per_kwh: 0.15 }).rate).toEqual({ ok: true, rate: 0.15 });
    expect(parseConfig({ ...base, cost_per_kwh: -1 }).rate).toMatchObject({ ok: false });
    expect(parseConfig({ ...base, currency: " eur " }).currency).toBe("EUR");
  });

  it("validates mode, title and currency types", () => {
    expect(parseConfig({ ...base, default_mode: "zoom" }).defaultMode).toBe("zoom");
    expect(() => parseConfig({ ...base, default_mode: "pan" })).toThrow(/default_mode/);
    expect(() => parseConfig({ ...base, title: 5 })).toThrow(/title/);
    expect(() => parseConfig({ ...base, currency: 5 })).toThrow(/currency/);
  });
});

describe("time-of-use cost", () => {
  const base = { type: "custom:x", entity: "sensor.power" };
  const tou = { tiers: { off: { rate: 0.1 }, peak: { rate: 0.5 } }, periods: [{ tier: "peak", from: "17:00", to: "21:00" }] };

  it("is parsed into a schedule, and there is no flat rate then", () => {
    const c = parseConfig({ ...base, tou });
    expect(c.tou).not.toBeNull();
    expect(c.tou!.tiers.get("peak")!.rate).toBe(0.5);
    expect(c.rate).toBeNull();
    expect(parseConfig(base).tou).toBeNull();
  });

  it("cannot be combined with a flat rate", () => {
    expect(() => parseConfig({ ...base, cost_per_kwh: 0.15, tou })).toThrow(/either "cost_per_kwh".*or "tou"/);
  });

  it("a bad schedule is a readable configuration error", () => {
    expect(() => parseConfig({ ...base, tou: { tiers: {} } })).toThrow(/tier/);
    expect(() => parseConfig({ ...base, tou: "peak" })).toThrow(/mapping/);
  });
});


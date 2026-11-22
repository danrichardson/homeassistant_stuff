import { describe, expect, it } from "vitest";
import { classifySeries, normalizeUnit, parseValue, resetsOnDecrease } from "../../src/math/units";

const CUBED = String.fromCharCode(179); // the superscript 3 in m3 / ft3
const DEGREE_C = String.fromCharCode(176) + "C";

describe("deciding how a series is measured", () => {
  it("power sensors are rates measured in watts, whatever W / kW / MW they report", () => {
    expect(classifySeries({ unit: "W" })).toMatchObject({ kind: "rate", unit: "W", factor: 1, qtyUnit: "kWh", isEnergy: true, qtyLabel: "Energy" });
    expect(classifySeries({ unit: "kW" })).toMatchObject({ kind: "rate", unit: "W", factor: 1000, qtyUnit: "kWh", isEnergy: true });
    expect(classifySeries({ unit: "MW" })).toMatchObject({ unit: "W", factor: 1_000_000 });
    // 1 kWh = 3.6e9 W*ms
    expect(classifySeries({ unit: "W" })!.unitMsPerQty).toBe(3_600_000_000);
  });

  it("volume and mass flows are rates; the integral is a volume or mass, not energy", () => {
    const lmin = classifySeries({ unit: "L/min" })!;
    expect(lmin).toMatchObject({ kind: "rate", unit: "L/min", factor: 1, qtyUnit: "L", isEnergy: false, qtyLabel: "Volume" });
    expect(lmin.unitMsPerQty).toBe(60_000); // 1 L/min for 60 s = 1 L
    expect(classifySeries({ unit: "L/h" })!.unitMsPerQty).toBe(3_600_000);
    expect(classifySeries({ unit: "gal/min" })).toMatchObject({ qtyUnit: "gal", qtyLabel: "Volume" });
    expect(classifySeries({ unit: "kg/h" })).toMatchObject({ qtyUnit: "kg", qtyLabel: "Mass" });
    const m3 = classifySeries({ unit: `m${CUBED}/h` })!; // as Home Assistant writes it
    expect(m3).toMatchObject({ kind: "rate", qtyUnit: `m${CUBED}`, unit: `m${CUBED}/h` });
    expect(m3.unitMsPerQty).toBe(3_600_000);
  });

  it("anything else with a unit is a level (average, min, max), never silently integrated", () => {
    for (const unit of [DEGREE_C, "%", "V", "A", "ppm", "km/h", "mm/h", "hPa", "lx", "dB", "", null, undefined]) {
      const info = classifySeries({ unit })!;
      expect(info.kind, String(unit)).toBe("level");
      expect(info.qtyUnit).toBeNull();
      expect(info.unitMsPerQty).toBeNull();
      expect(info.isEnergy).toBe(false);
    }
    expect(classifySeries({ unit: DEGREE_C })!.unit).toBe(DEGREE_C);
  });

  it("state_class total / total_increasing makes a counter; energy counters are kWh and can be priced", () => {
    expect(classifySeries({ unit: "kWh", stateClass: "total_increasing" })).toMatchObject({ kind: "counter", unit: "kWh", factor: 1, qtyUnit: "kWh", isEnergy: true });
    expect(classifySeries({ unit: "Wh", stateClass: "total" })).toMatchObject({ kind: "counter", unit: "kWh", factor: 0.001, isEnergy: true });
    expect(classifySeries({ unit: "MWh", stateClass: "total" })).toMatchObject({ unit: "kWh", factor: 1000 });
    expect(classifySeries({ unit: "L", stateClass: "total_increasing" })).toMatchObject({ kind: "counter", unit: "L", qtyUnit: "L", isEnergy: false, qtyLabel: "Increase" });
    expect(classifySeries({ unit: `m${CUBED}`, stateClass: "total_increasing" })).toMatchObject({ kind: "counter", unit: `m${CUBED}` });
    expect(classifySeries({ unit: "kWh", stateClass: "measurement" })!.kind).toBe("level"); // no state_class total: not a counter
  });

  it("state_class beats the unit; an explicit kind beats both", () => {
    expect(classifySeries({ unit: "W", stateClass: "total_increasing" })!.kind).toBe("counter");
    expect(classifySeries({ unit: "W", kind: "level" })).toMatchObject({ kind: "level", unit: "W" });
    expect(classifySeries({ unit: "kWh", kind: "counter" })!.isEnergy).toBe(true);
    expect(classifySeries({ unit: DEGREE_C, kind: "counter" })).toMatchObject({ kind: "counter", unit: DEGREE_C });
    expect(classifySeries({ unit: "W", kind: "auto" })!.kind).toBe("rate"); // auto means "decide for me"
  });

  it("kind: rate on a unit that is a quantity per time works; on anything else it is refused (null)", () => {
    expect(classifySeries({ unit: "km/h", kind: "rate" })).toMatchObject({ kind: "rate", qtyUnit: "km", unitMsPerQty: 3_600_000 });
    expect(classifySeries({ unit: "mm/h", kind: "rate" })).toMatchObject({ qtyUnit: "mm" });
    expect(classifySeries({ unit: DEGREE_C, kind: "rate" })).toBeNull();
    expect(classifySeries({ unit: "", kind: "rate" })).toBeNull();
    expect(classifySeries({ unit: "/h", kind: "rate" })).toBeNull();
    expect(classifySeries({ unit: "L/fortnight", kind: "rate" })).toBeNull();
  });

  it("normalizes superscript 3 and whitespace in a unit", () => {
    expect(normalizeUnit(` m${CUBED} `)).toBe("m3");
    expect(normalizeUnit(null)).toBe("");
  });

  it("parseValue still treats zero as a reading and junk as unknown", () => {
    expect(parseValue("0", 1)).toBe(0);
    expect(parseValue("unavailable", 1)).toBeNull();
    expect(parseValue("21.5", 1)).toBe(21.5);
  });
});

describe("when a counter going down is a reset", () => {
  it("total_increasing always; a utility meter (total with last_reset) too; a plain total never", () => {
    expect(resetsOnDecrease("total_increasing", false)).toBe(true);
    expect(resetsOnDecrease("total", true)).toBe(true); // HA utility_meter: restarts daily / monthly
    expect(resetsOnDecrease("total", false)).toBe(false); // a net figure that can really go down
    expect(resetsOnDecrease(null, false)).toBe(true); // kind: counter without a state_class
    expect(resetsOnDecrease(undefined, false)).toBe(true);
  });
});


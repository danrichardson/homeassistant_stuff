// Units and series kinds. A series is one of three kinds, which decides what "measure" means:
//
//   rate     a quantity per time (W, L/min): integrate over time -> energy (kWh), volume (L), ...
//   level    a value at a moment (temperature, humidity, %): time-weighted average, min, max, change
//   counter  a running total (kWh meter, water meter): the increase over the range, reset-aware
//
// Inside the app every reading is held in the series' CANONICAL unit (`UnitInfo.unit`): watts for any
// power sensor (so W and kW series share an axis), and the sensor's own unit for everything else.
// Conversion happens once, in normalize.ts, using `UnitInfo.factor`. Anything unsupported is reported,
// never guessed.

export const MS_PER_HOUR = 3_600_000;
/** 1 kWh = 3,600,000 W*s = 3,600,000,000 W*ms. */
export const WATT_MS_PER_KWH = 3_600_000_000;

export type Kind = "rate" | "level" | "counter";

export interface UnitInfo {
  kind: Kind;
  /** The unit readings are held and drawn in (e.g. "W" even for a kW sensor). */
  unit: string;
  /** Multiply a reading by this to get it in `unit`. */
  factor: number;
  /** rate: what the integral is measured in ("kWh", "L"). counter: the counter's own unit. level: null. */
  qtyUnit: string | null;
  /** rate only: (`unit` x milliseconds) in one `qtyUnit`; null for the other kinds. */
  unitMsPerQty: number | null;
  /** The quantity is energy, so it can be priced (flat rate or time of use). */
  isEnergy: boolean;
  /** "Energy", "Volume", "Increase" ... for the headline number. */
  qtyLabel: string;
}

/** Trim, and write a superscript 3 (as in m3 or ft3) as a plain 3, so units compare reliably. */
export function normalizeUnit(unit: string | null | undefined): string {
  if (unit == null) return "";
  return unit.trim().split(String.fromCharCode(179)).join("3");
}

// --- power -------------------------------------------------------------------

const WATT_FACTORS: Record<string, number> = {
  W: 1,
  kW: 1000,
  MW: 1_000_000,
};

/** Multiplier to convert a power reading in `unit` to watts, or null if it is not a power unit. */
export function unitFactor(unit: string | null | undefined): number | null {
  if (unit == null) return null;
  const factor = WATT_FACTORS[unit.trim()];
  return factor === undefined ? null : factor;
}

export function isSupportedPowerUnit(unit: string | null | undefined): boolean {
  return unitFactor(unit) !== null;
}

// --- flows (quantity per time) -------------------------------------------------

const TIME_MS: Record<string, number> = { s: 1000, min: 60_000, h: 3_600_000, d: 86_400_000 };
/** Quantities whose flow we integrate automatically (volume and mass). Others need `kind: rate`. */
const AUTO_FLOW_QTY = new Set(["L", "mL", "m3", "ft3", "gal", "kg", "g"]);
const MASS = new Set(["kg", "g"]);

function parseFlow(raw: string, auto: boolean): { qty: string; ms: number } | null {
  const trimmed = raw.trim();
  const slash = trimmed.lastIndexOf("/");
  if (slash <= 0) return null;
  const numerator = trimmed.slice(0, slash).trim();
  const denominator = trimmed.slice(slash + 1).trim();
  const ms = TIME_MS[denominator];
  if (ms === undefined || numerator === "") return null;
  if (auto && !AUTO_FLOW_QTY.has(normalizeUnit(numerator))) return null;
  return { qty: numerator, ms };
}

// --- counters ------------------------------------------------------------------

const ENERGY_COUNTER_FACTORS: Record<string, number> = { Wh: 0.001, kWh: 1, MWh: 1000 };

// --- classification --------------------------------------------------------------

export interface ClassifyInput {
  /** The entity's unit_of_measurement attribute. */
  unit?: string | null;
  /** The entity's state_class attribute (measurement, total, total_increasing). */
  stateClass?: string | null;
  /** Explicit choice from the card config; anything but rate / level / counter means "decide for me". */
  kind?: string | null;
}

function asRate(rawUnit: string, auto: boolean): UnitInfo | null {
  const w = unitFactor(rawUnit);
  if (w !== null) {
    return { kind: "rate", unit: "W", factor: w, qtyUnit: "kWh", unitMsPerQty: WATT_MS_PER_KWH, isEnergy: true, qtyLabel: "Energy" };
  }
  const flow = parseFlow(rawUnit, auto);
  if (!flow) return null;
  const q = normalizeUnit(flow.qty);
  return {
    kind: "rate",
    unit: rawUnit.trim(),
    factor: 1,
    qtyUnit: flow.qty,
    unitMsPerQty: flow.ms,
    isEnergy: false,
    qtyLabel: MASS.has(q) ? "Mass" : AUTO_FLOW_QTY.has(q) ? "Volume" : "Total",
  };
}

function asCounter(rawUnit: string): UnitInfo {
  const unit = rawUnit.trim();
  const energy = ENERGY_COUNTER_FACTORS[unit];
  if (energy !== undefined) {
    return { kind: "counter", unit: "kWh", factor: energy, qtyUnit: "kWh", unitMsPerQty: null, isEnergy: true, qtyLabel: "Energy" };
  }
  return { kind: "counter", unit, factor: 1, qtyUnit: unit, unitMsPerQty: null, isEnergy: false, qtyLabel: "Increase" };
}

function asLevel(rawUnit: string): UnitInfo {
  return { kind: "level", unit: rawUnit.trim(), factor: 1, qtyUnit: null, unitMsPerQty: null, isEnergy: false, qtyLabel: "" };
}

/**
 * Decide how a series is measured. Precedence: an explicit `kind` from the config, then the
 * entity's state_class (total / total_increasing is a counter), then the unit (power and
 * volume or mass flows are rates), and otherwise a level. Returns null when an explicit
 * `kind: rate` is asked of a unit that cannot be integrated.
 */
export function classifySeries(input: ClassifyInput): UnitInfo | null {
  const rawUnit = input.unit ?? "";
  const kind = input.kind === "rate" || input.kind === "level" || input.kind === "counter" ? input.kind : null;
  if (kind === "level") return asLevel(rawUnit);
  if (kind === "counter") return asCounter(rawUnit);
  if (kind === "rate") return asRate(rawUnit, false);
  if (input.stateClass === "total" || input.stateClass === "total_increasing") return asCounter(rawUnit);
  return asRate(rawUnit, true) ?? asLevel(rawUnit);
}

/**
 * Does a DECREASE of a counter mean it was reset (so the new value counts as increase since the reset)?
 *  - total_increasing (and a counter with no state_class): yes, that is Home Assistant's own rule;
 *  - total WITH a `last_reset` attribute (HA's utility_meter sensors, which restart daily / monthly): yes;
 *  - total without one (a net figure that can really go down): no, a decrease is a real negative change.
 */
export function resetsOnDecrease(stateClass: string | null | undefined, hasLastReset: boolean): boolean {
  if (stateClass === "total") return hasLastReset;
  return true;
}

// --- numbers ---------------------------------------------------------------------

// Strict decimal syntax. Number("") === 0 and Number("0x10") === 16, both of
// which must NOT become readings.
const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/**
 * Parse a Home Assistant state string (or number) into the canonical unit.
 * Returns null for unknown / unavailable / empty / non-numeric / non-finite.
 * Note: the string "0" and the number 0 are real zero readings.
 */
export function parseValue(raw: unknown, factor: number): number | null {
  let n: number;
  if (typeof raw === "number") {
    n = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!DECIMAL.test(trimmed)) return null;
    n = Number(trimmed);
  } else {
    return null;
  }
  if (!Number.isFinite(n)) return null;
  const converted = n * factor;
  return Number.isFinite(converted) ? converted : null;
}

/** Energy in kWh for a constant `value` in watts held for `ms` milliseconds. */
export function wattsMsToKwh(value: number, ms: number): number {
  return (value * ms) / WATT_MS_PER_KWH;
}

/** The info of a plain power sensor in W / kW (for tests and as a ready-made example). */
export const POWER_INFO: UnitInfo = classifySeries({ unit: "W" }) as UnitInfo;

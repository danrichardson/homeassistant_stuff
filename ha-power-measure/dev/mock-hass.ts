// A simulated Home Assistant `hass` object for the local demo and Playwright.
// SYNTHETIC data only. It answers the same two WebSocket commands the card
// uses, in the real wire formats (history: epoch SECONDS `lu`; statistics:
// epoch MILLISECONDS start/end), so normalization is exercised end to end.

import {
  generateMinutes,
  MIN,
  PROFILE_GRID_TO_AC,
  PROFILE_INVERTER,
  PROFILE_SOLAR,
  profileWatts,
  type MinuteSample,
  type Profile,
} from "./synthetic";

export type Scenario =
  | "normal"
  | "gap"
  | "statsonly"
  | "nodata"
  | "kw"
  | "badunit"
  | "multi"
  | "levels"
  | "flow"
  | "counter"
  | "threeunits";

export interface MockOptions {
  scenario: Scenario;
  now: number;
  latencyMs: number;
  /** The primary entity id (the single-sensor demos use only this one). */
  entityId: string;
}

export interface MockHass {
  hass: Record<string, unknown>;
  /** Ground-truth minute samples of the PRIMARY entity as served by history (after any gap). */
  samples: MinuteSample[];
  /** Ground truth for every entity as served (a gap's minutes are missing). */
  all: Record<string, MinuteSample[]>;
  /** The complete truth for every entity, including minutes a gap hides. */
  full: Record<string, MinuteSample[]>;
  eventStartMs: number;
  callLog: Array<Record<string, unknown>>;
}

/** The four series of the multi-series demo (the primary entity is "Grid Use"). */
export const MULTI_EXTRA = [
  { id: "sensor.synthetic_solar_input", name: "Solar Input", color: "#f59e0b", profile: PROFILE_SOLAR, onChange: false },
  { id: "sensor.synthetic_grid_to_ac500", name: "Power Draw (Grid to AC500)", color: "#14b8a6", profile: PROFILE_GRID_TO_AC, onChange: false },
  // reports only when its value changes, so there are very few rows in history
  { id: "sensor.synthetic_inverter_output", name: "Inverter Output", color: "#10b981", profile: PROFILE_INVERTER, onChange: true },
] as const;

/** Other kinds of sensor, for the "levels", "flow" and "counter" demos. */
export const TEMP_ID = "sensor.synthetic_room_temp";
export const FLOW_ID = "sensor.synthetic_water_flow";
export const ENERGY_ID = "sensor.synthetic_grid_energy"; // a lifetime kWh counter
export const TODAY_ID = "sensor.synthetic_grid_today"; // a kWh counter that resets at local midnight
export const ENERGY_START_KWH = 1234.5;
export const DEMO_ZONE = "America/Los_Angeles";

const HOUR = 60 * MIN;
const DEGREE_C = String.fromCharCode(176) + "C";

/** Piecewise-linear profile with sharp steps for the water flow (liters per minute). */
function stepProfile(steps: ReadonlyArray<readonly [number, number, number]>): Profile {
  return (m) => {
    for (const [from, to, value] of steps) if (m >= from && m < to) return value;
    return 0;
  };
}

const TEMP_PROFILE: Profile = (m) => 21 + 3 * Math.sin((2 * Math.PI * (m + 600)) / (24 * 60));
const FLOW_PROFILE = stepProfile([
  [-420, -405, 8],
  [-300, -290, 12],
  [-130, -100, 6],
  [30, 45, 9],
]);

export function createMockHass(opts: MockOptions): MockHass {
  const { scenario, now, entityId } = opts;
  const baseNow = Math.floor(now / MIN) * MIN;
  // The ~2.4 kW event starts six hours ago; history reaches back 72 h.
  const eventStartMs = baseNow - 6 * HOUR;
  const retentionStart = baseNow - 72 * HOUR;

  interface Sensor {
    id: string;
    name: string;
    onChange: boolean; // history only has a row when the value changes
    full: MinuteSample[]; // every minute, including minutes inside a gap
    served: MinuteSample[]; // what a real sensor would have recorded
    unit: string;
    stateClass: string;
    deviceClass: string;
    format: (value: number) => string;
    scale: number; // statistics scale (kW demo)
    levelStats: boolean; // statistics rows carry min and max
    lastReset?: string; // like a utility_meter: state_class total plus a last_reset attribute
  }

  const sensors = new Map<string, Sensor>();

  // gap scenario: the primary sensor is `unavailable` for 15 minutes starting ~E+20.
  // Aligned to 5-minute boundaries so raw and 5-minute statistics agree on coverage.
  const gapStart = Math.ceil((eventStartMs + 20 * MIN) / (5 * MIN)) * (5 * MIN);
  const gapEnd = gapStart + 15 * MIN;
  const inGap = (id: string, t: number): boolean => scenario === "gap" && id === entityId && t >= gapStart && t < gapEnd;

  const powerUnit = scenario === "kw" ? "kW" : "W";
  const scale = scenario === "kw" ? 0.001 : 1;
  const addPower = (id: string, name: string, profile: Profile, onChange: boolean): void => {
    const full = generateMinutes(retentionStart, baseNow + MIN, eventStartMs, profile);
    sensors.set(id, {
      id,
      name,
      onChange,
      full,
      served: full.filter((s) => !inGap(id, s.timeMs)),
      unit: powerUnit,
      stateClass: "measurement",
      deviceClass: "power",
      format: (v) => String(Math.round(v * scale * 10000) / 10000),
      scale,
      levelStats: false,
    });
  };
  addPower(entityId, "Power Minute Average", profileWatts, false);
  const primary = sensors.get(entityId)!;

  if (scenario === "multi") for (const e of MULTI_EXTRA) addPower(e.id, e.name, e.profile, e.onChange);

  if (scenario === "levels" || scenario === "threeunits") {
    const full = generateMinutes(retentionStart, baseNow + MIN, eventStartMs, TEMP_PROFILE);
    sensors.set(TEMP_ID, {
      id: TEMP_ID, name: "Room Temperature", onChange: true, full, served: full,
      unit: DEGREE_C, stateClass: "measurement", deviceClass: "temperature",
      format: (v) => String(Math.round(v * 10) / 10), scale: 1, levelStats: true,
    });
  }
  if (scenario === "flow" || scenario === "threeunits") {
    const full = generateMinutes(retentionStart, baseNow + MIN, eventStartMs, FLOW_PROFILE);
    sensors.set(FLOW_ID, {
      id: FLOW_ID, name: "Water Flow", onChange: true, full, served: full,
      unit: "L/min", stateClass: "measurement", deviceClass: "volume_flow_rate",
      format: (v) => String(Math.round(v * 10) / 10), scale: 1, levelStats: false,
    });
  }
  if (scenario === "counter") {
    // Two kWh counters fed by the primary power series: the minute that ends at row k+1 accrues P_k.
    // The counter's value at row k is the total of everything BEFORE minute k (so linear interpolation
    // between rows equals the held power exactly). "Today" restarts from zero at local midnight.
    const zoneDay = new Intl.DateTimeFormat("en-US", { timeZone: DEMO_ZONE, year: "numeric", month: "numeric", day: "numeric" });
    const lifetime: MinuteSample[] = [];
    const today: MinuteSample[] = [];
    let total = ENERGY_START_KWH;
    let dayTotal = 0;
    let lastDay = "";
    for (const s of primary.full) {
      const day = zoneDay.format(new Date(s.timeMs));
      if (day !== lastDay) {
        dayTotal = 0; // the daily meter restarts
        lastDay = day;
      }
      lifetime.push({ timeMs: s.timeMs, value: total });
      today.push({ timeMs: s.timeMs, value: dayTotal });
      const kwh = s.value / 60_000; // W for 60 s
      total += kwh;
      dayTotal += kwh;
    }
    const kwh3 = (v: number): string => String(Math.round(v * 1000) / 1000);
    sensors.set(ENERGY_ID, {
      id: ENERGY_ID, name: "Grid Energy", onChange: true, full: lifetime, served: lifetime,
      unit: "kWh", stateClass: "total_increasing", deviceClass: "energy", format: kwh3, scale: 1, levelStats: false,
    });
    sensors.set(TODAY_ID, {
      // A real utility_meter: state_class total with a last_reset attribute (it restarts at local midnight).
      id: TODAY_ID, name: "Grid Used Today", onChange: true, full: today, served: today,
      unit: "kWh", stateClass: "total", deviceClass: "energy", format: kwh3, scale: 1, levelStats: false,
      lastReset: new Date(baseNow).toISOString(),
    });
  }

  const callLog: Array<Record<string, unknown>> = [];
  const badunit = scenario === "badunit";

  const historyRows = (s: Sensor, startMs: number, endMs: number): unknown[] => {
    if (scenario === "statsonly" || scenario === "nodata") return [];
    const rows: Array<{ s: string; lu: number }> = [];
    // Real HA: first row is the state in force at start_time, stamped at start_time.
    const before = [...s.full].reverse().find((x) => x.timeMs <= startMs);
    if (before) rows.push({ s: inGap(s.id, before.timeMs) ? "unavailable" : s.format(before.value), lu: startMs / 1000 });
    let wasGap = before ? inGap(s.id, before.timeMs) : false;
    let lastState = rows.length > 0 ? rows[rows.length - 1]!.s : "";
    for (const x of s.full) {
      if (x.timeMs <= startMs || x.timeMs > endMs) continue;
      const g = inGap(s.id, x.timeMs);
      if (g && wasGap) continue; // `unavailable` is one state change, not one per minute
      const state = g ? "unavailable" : s.format(x.value);
      wasGap = g;
      if (s.onChange && state === lastState) continue; // unchanged: a real change-driven sensor stays silent
      rows.push({ s: state, lu: x.timeMs / 1000 + 0.137 });
      lastState = state;
    }
    return rows;
  };

  const statRows = (s: Sensor, startMs: number, endMs: number, periodMs: number): unknown[] => {
    if (scenario === "nodata") return [];
    const rows: unknown[] = [];
    for (let t = Math.floor(startMs / periodMs) * periodMs; t < endMs; t += periodMs) {
      const inBin = s.served.filter((x) => x.timeMs >= t && x.timeMs < t + periodMs);
      if (inBin.length === 0) continue; // no data in the bin => no row (a gap)
      const mean = inBin.reduce((a, x) => a + x.value, 0) / inBin.length;
      const row: Record<string, number> = { start: t, end: t + periodMs, mean: Math.round(mean * s.scale * 1000) / 1000 };
      if (s.levelStats) {
        row.min = Math.round(Math.min(...inBin.map((x) => x.value)) * 1000) / 1000;
        row.max = Math.round(Math.max(...inBin.map((x) => x.value)) * 1000) / 1000;
      }
      rows.push(row);
    }
    return rows;
  };

  const callWS = async <T,>(message: Record<string, unknown>): Promise<T> => {
    callLog.push(message);
    if (opts.latencyMs > 0) await new Promise((r) => setTimeout(r, opts.latencyMs));
    const start = Date.parse(String(message.start_time));
    const end = Date.parse(String(message.end_time));
    const ids = (message.entity_ids ?? message.statistic_ids ?? []) as string[];
    const out: Record<string, unknown> = {};
    if (message.type === "history/history_during_period") {
      for (const id of ids) {
        const s = sensors.get(id);
        if (s) out[id] = historyRows(s, start, end);
      }
      return out as T;
    }
    if (message.type === "recorder/statistics_during_period") {
      const periodMs = message.period === "5minute" ? 5 * MIN : HOUR;
      for (const id of ids) {
        const s = sensors.get(id);
        if (s) out[id] = statRows(s, start, end, periodMs);
      }
      return out as T;
    }
    throw Object.assign(new Error("Unknown command."), { code: "unknown_command" });
  };

  const states: Record<string, unknown> = {};
  for (const s of sensors.values()) {
    const last = s.full[s.full.length - 1]!;
    // The primary entity reports a long decimal, like the real sensor does.
    const state = s.id === entityId ? String(Number(s.format(last.value)) + 0.123456789) : s.format(last.value);
    states[s.id] = {
      // "badunit": a state that is not a number at all (like an on/off sensor)
      state: badunit && s.id === entityId ? "on" : state,
      last_updated: new Date(baseNow).toISOString(),
      attributes: {
        friendly_name: s.name,
        unit_of_measurement: badunit && s.id === entityId ? "" : s.unit,
        device_class: s.deviceClass,
        state_class: s.stateClass,
        ...(s.lastReset ? { last_reset: s.lastReset } : {}),
      },
    };
  }

  const hass = {
    callWS,
    states,
    locale: { language: "en-US", time_zone: "local" },
    config: { time_zone: DEMO_ZONE },
  };

  const all: Record<string, MinuteSample[]> = {};
  const full: Record<string, MinuteSample[]> = {};
  for (const s of sensors.values()) {
    all[s.id] = s.served;
    full[s.id] = s.full;
  }
  return { hass, samples: sensors.get(entityId)!.served, all, full, eventStartMs, callLog };
}

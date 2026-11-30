// Card configuration: parse and validate dashboard YAML. Structural errors
// throw (Home Assistant shows them as a config error); a bad tariff does not
// break the card, it just suppresses cost and says why.
//
// Two forms are accepted:
//   entity: sensor.x                     -> one series (cost on when a rate is set)
//   series: [{ entity, name, color }]    -> up to 8 series, each measured separately
// Series are NEVER summed: energy is reported per series.

import { checkRate, type RateCheck } from "../math/cost";
import { parseTou, type TouSchedule } from "../math/tou";
import type { Kind } from "../math/units";
import type { Mode } from "../chart/selection-model";

export interface SeriesConfig {
  entity: string;
  name?: string;
  color?: string;
  cost?: boolean; // show a cost for this series (default false; true for the single-entity form)
  kind?: "auto" | Kind; // how to measure it; auto (default) decides from the entity's state_class and unit
}

export interface PowerMeasureCardConfig {
  type: string;
  entity?: string;
  series?: SeriesConfig[];
  title?: string;
  hours?: number; // default 24
  cost_per_kwh?: number; // flat rate; no default real-world rate
  tou?: unknown; // time-of-use schedule (see math/tou.ts); replaces cost_per_kwh
  currency?: string; // default USD
  default_mode?: Mode; // default measure (right-drag does the other one)
  refresh_minutes?: number; // default 5, 0 = off
  display_average_minutes?: number; // display-only smoothing, default 1 (raw)
  stroke_width?: number; // default 2
  compact?: boolean; // a plain graph until touched: no title row, toolbar on hover / focus / tap
  fixed_height?: boolean; // compact only: never grow; the result is one line over the time axis instead of the panel
  height?: number; // chart height in px; default 270 (210 on a narrow card), 168 when compact
  debug?: boolean;
}

export interface ResolvedSeries {
  entity: string;
  name: string | undefined; // undefined: use the entity's friendly name
  color: string;
  cost: boolean;
  kind: Kind | null; // null: decide from the entity
}

export interface ResolvedConfig {
  series: ResolvedSeries[];
  title: string | undefined;
  hours: number;
  rate: RateCheck | null; // null: no flat rate configured
  tou: TouSchedule | null; // null: no time-of-use schedule
  currency: string;
  defaultMode: Mode;
  refreshMinutes: number;
  displayAverageMinutes: number;
  strokeWidth: number;
  compact: boolean;
  fixedHeight: boolean; // compact only: the result is one line, so the card keeps its height
  height: number | null; // null: the chart's own default for its width (or the compact height)
  debug: boolean;
}

export const DEFAULT_HOURS = 24;
export const MAX_HOURS = 168;
export const MAX_SERIES = 8;
export const DEFAULT_REFRESH_MINUTES = 5;
export const MIN_HEIGHT = 120;
export const MAX_HEIGHT = 600;

export const DEFAULT_COLORS: readonly string[] = [
  "var(--primary-color, #03a9f4)",
  "#f59e0b",
  "#14b8a6",
  "#a78bfa",
  "#f472b6",
  "#84cc16",
  "#f97316",
  "#38bdf8",
];

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

function numberIn(value: unknown, name: string, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`"${name}" must be a number from ${min} to ${max}`);
  }
  return value;
}

function parseKind(value: unknown, where: string): Kind | null {
  if (value === undefined || value === "auto") return null;
  if (value === "rate" || value === "level" || value === "counter") return value;
  throw new Error(`${where}: "kind" must be auto, rate, level or counter`);
}

export function parseConfig(raw: unknown): ResolvedConfig {
  if (raw === null || typeof raw !== "object") throw new Error("Invalid configuration");
  const c = raw as Record<string, unknown>;

  let series: ResolvedSeries[];
  if (c.entity !== undefined && c.series !== undefined) {
    throw new Error('Use either "entity" or "series", not both');
  }
  if (c.series !== undefined) {
    if (!Array.isArray(c.series) || c.series.length === 0) {
      throw new Error('"series" must be a non-empty list');
    }
    if (c.series.length > MAX_SERIES) throw new Error(`"series" can have at most ${MAX_SERIES} entries`);
    const seen = new Set<string>();
    series = c.series.map((item: unknown, i: number): ResolvedSeries => {
      if (item === null || typeof item !== "object") throw new Error(`series ${i + 1} must be a mapping`);
      const s = item as Record<string, unknown>;
      if (typeof s.entity !== "string" || !ENTITY_ID.test(s.entity)) {
        throw new Error(`series ${i + 1}: "entity" must look like sensor.my_power`);
      }
      if (seen.has(s.entity)) throw new Error(`series ${i + 1}: ${s.entity} is listed twice`);
      seen.add(s.entity);
      if (s.name !== undefined && typeof s.name !== "string") throw new Error(`series ${i + 1}: "name" must be text`);
      if (s.color !== undefined && (typeof s.color !== "string" || s.color.trim() === "")) {
        throw new Error(`series ${i + 1}: "color" must be a CSS color`);
      }
      if (s.cost !== undefined && typeof s.cost !== "boolean") {
        throw new Error(`series ${i + 1}: "cost" must be true or false`);
      }
      return {
        entity: s.entity,
        name: s.name as string | undefined,
        color: (s.color as string | undefined)?.trim() || DEFAULT_COLORS[i % DEFAULT_COLORS.length]!,
        cost: s.cost === true,
        kind: parseKind(s.kind, `series ${i + 1}`),
      };
    });
  } else {
    if (typeof c.entity !== "string" || !ENTITY_ID.test(c.entity)) {
      throw new Error('"entity" (or a "series" list) is required; an entity looks like sensor.my_power');
    }
    series = [{ entity: c.entity, name: undefined, color: DEFAULT_COLORS[0]!, cost: true, kind: parseKind(c.kind, "config") }];
  }

  const hours = numberIn(c.hours, "hours", Number.MIN_VALUE, MAX_HOURS, DEFAULT_HOURS);

  let defaultMode: Mode = "measure";
  if (c.default_mode !== undefined) {
    if (c.default_mode !== "zoom" && c.default_mode !== "measure") {
      throw new Error('"default_mode" must be "zoom" or "measure"');
    }
    defaultMode = c.default_mode;
  }

  if (c.title !== undefined && typeof c.title !== "string") throw new Error('"title" must be text');
  if (c.currency !== undefined && typeof c.currency !== "string") {
    throw new Error('"currency" must be a currency code such as USD');
  }

  if (c.compact !== undefined && typeof c.compact !== "boolean") throw new Error('"compact" must be true or false');
  if (c.fixed_height !== undefined && typeof c.fixed_height !== "boolean") throw new Error('"fixed_height" must be true or false');

  let tou: TouSchedule | null = null;
  if (c.tou !== undefined) {
    if (c.cost_per_kwh !== undefined) throw new Error('Use either "cost_per_kwh" (one flat rate) or "tou", not both');
    tou = parseTou(c.tou);
  }

  return {
    series,
    title: c.title as string | undefined,
    hours,
    rate: checkRate(c.cost_per_kwh),
    tou,
    currency: (c.currency as string | undefined)?.trim().toUpperCase() || "USD",
    defaultMode,
    refreshMinutes: numberIn(c.refresh_minutes, "refresh_minutes", 0, 1440, DEFAULT_REFRESH_MINUTES),
    displayAverageMinutes: Math.round(numberIn(c.display_average_minutes, "display_average_minutes", 1, 60, 1)),
    strokeWidth: numberIn(c.stroke_width, "stroke_width", 0.5, 6, 2),
    compact: c.compact === true,
    fixedHeight: c.compact === true && c.fixed_height === true,
    height: c.height === undefined ? null : Math.round(numberIn(c.height, "height", MIN_HEIGHT, MAX_HEIGHT, MIN_HEIGHT)),
    debug: c.debug === true,
  };
}

// Time-of-use pricing: which rate tier is in force at each moment, and how much
// of a measured energy fell in each tier. Pure (no DOM, no hass, no Intl): the time
// zone comes in as a function `offsetOf(utcMs) -> ms to add to UTC to get wall time`,
// so DST is handled by whoever supplies the zone and tests can supply fake ones.
//
// Rules the schedule follows:
//  - Times are wall-clock times in the display zone (Home Assistant's time zone).
//  - The first period that matches wins; anything unmatched is the default tier.
//  - A period that wraps midnight (from > to) is split at midnight, each half
//    applying to its OWN calendar day's weekday.
//  - A holiday is a whole day in `holiday_tier` (default: the default tier).

import type { Segment, Ramp } from "./gaps";
import { WATT_MS_PER_KWH } from "./units";
import type { TimeRange } from "../data/types";

export interface TouTier {
  id: string;
  name: string;
  color: string;
  /** All-in price per kWh in this tier (what the bill adds up to, taxes and adders included). */
  rate: number;
}

export interface TouPeriod {
  tier: string;
  days: ReadonlySet<number>; // 0 = Sunday ... 6 = Saturday
  fromMin: number; // minute of the day, 0..1440
  toMin: number;
  months: ReadonlySet<number> | null; // 1..12, null = every month
}

export interface TouSchedule {
  tiers: ReadonlyMap<string, TouTier>;
  defaultTier: string;
  holidayTier: string;
  holidays: ReadonlySet<string>; // YYYY-MM-DD
  periods: readonly TouPeriod[];
  showOnChart: boolean;
}

export interface TierSpan {
  tier: string;
  startMs: number;
  endMs: number;
}

export interface TierEnergy {
  tier: string;
  /** Energy (kWh, signed) in this tier over the time the figure represents. */
  kwh: number;
  /** Time represented in this tier, seconds. */
  seconds: number;
}

export const MAX_TIERS = 8;
const TIER_COLORS: Record<string, string> = {
  "off-peak": "#22c55e",
  "mid-peak": "#f59e0b",
  peak: "#ef4444",
  "on-peak": "#ef4444",
};
const FALLBACK_COLORS = ["#38bdf8", "#a78bfa", "#f472b6", "#84cc16", "#f97316", "#14b8a6", "#eab308", "#94a3b8"];

// --- parsing ---------------------------------------------------------------

const DAY_NAMES: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const HHMM = /^(\d{1,2}):(\d{2})$/;
const DATE = /^\d{4}-\d{2}-\d{2}/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date);
}

function minuteOfDay(value: unknown, field: string, where: string): number {
  if (typeof value !== "string") throw new Error(`${where}: "${field}" must be a time like "17:00"`);
  const m = HHMM.exec(value.trim());
  if (!m) throw new Error(`${where}: "${field}" must be a time like "17:00" (got "${value}")`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && min !== 0)) {
    throw new Error(`${where}: "${field}" is not a valid time (got "${value}")`);
  }
  return h * 60 + min;
}

function parseDays(value: unknown, where: string): Set<number> {
  const all = [0, 1, 2, 3, 4, 5, 6];
  if (value === undefined || value === "all") return new Set(all);
  if (value === "weekdays") return new Set([1, 2, 3, 4, 5]);
  if (value === "weekends") return new Set([0, 6]);
  const list = typeof value === "string" ? [value] : value;
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error(`${where}: "days" must be all, weekdays, weekends, or a list such as [mon, tue]`);
  }
  const out = new Set<number>();
  for (const d of list) {
    const n = typeof d === "string" ? DAY_NAMES[d.trim().toLowerCase().slice(0, 3)] : undefined;
    if (n === undefined) throw new Error(`${where}: "${String(d)}" is not a day (use mon, tue, wed, thu, fri, sat, sun)`);
    out.add(n);
  }
  return out;
}

/** A holiday date as YYYY-MM-DD. A YAML date may arrive as a Date (UTC midnight) or as an ISO string. */
function holidayKey(value: unknown, where: string): string {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString().slice(0, 10);
  if (typeof value === "string" && DATE.test(value.trim())) return value.trim().slice(0, 10);
  throw new Error(`${where}: "${String(value)}" is not a date like 2026-12-25`);
}

/** Validate the `tou:` block of the card config. Throws a readable Error for anything wrong. */
export function parseTou(raw: unknown): TouSchedule {
  if (!isRecord(raw)) throw new Error('"tou" must be a mapping with "tiers" (and optionally "periods")');
  if (!isRecord(raw.tiers) || Object.keys(raw.tiers).length === 0) {
    throw new Error('tou: "tiers" must list at least one tier, e.g. peak: { rate: 0.52 }');
  }
  const ids = Object.keys(raw.tiers);
  if (ids.length > MAX_TIERS) throw new Error(`tou: at most ${MAX_TIERS} tiers`);
  const tiers = new Map<string, TouTier>();
  ids.forEach((id, i) => {
    const t = (raw.tiers as Record<string, unknown>)[id];
    const where = `tou tier "${id}"`;
    if (!isRecord(t)) throw new Error(`${where}: must be a mapping such as { rate: 0.12 }`);
    const rate = t.rate;
    if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0) {
      throw new Error(`${where}: "rate" must be a number of 0 or more ($ per kWh, all-in)`);
    }
    if (t.name !== undefined && typeof t.name !== "string") throw new Error(`${where}: "name" must be text`);
    if (t.color !== undefined && (typeof t.color !== "string" || t.color.trim() === "")) {
      throw new Error(`${where}: "color" must be a CSS color`);
    }
    tiers.set(id, {
      id,
      name: (t.name as string | undefined)?.trim() || id,
      color: (t.color as string | undefined)?.trim() || TIER_COLORS[id.toLowerCase()] || FALLBACK_COLORS[i % FALLBACK_COLORS.length]!,
      rate,
    });
  });

  const known = (id: unknown, what: string): string => {
    if (typeof id !== "string" || !tiers.has(id)) {
      throw new Error(`tou: ${what} "${String(id)}" is not one of the tiers (${ids.join(", ")})`);
    }
    return id;
  };
  const defaultTier = raw.default === undefined ? ids[0]! : known(raw.default, '"default"');
  const holidayTier = raw.holiday_tier === undefined ? defaultTier : known(raw.holiday_tier, '"holiday_tier"');

  const periods: TouPeriod[] = [];
  if (raw.periods !== undefined) {
    if (!Array.isArray(raw.periods)) throw new Error('tou: "periods" must be a list');
    raw.periods.forEach((p: unknown, i: number) => {
      const where = `tou period ${i + 1}`;
      if (!isRecord(p)) throw new Error(`${where}: must be a mapping such as { tier: peak, from: "17:00", to: "21:00" }`);
      const tier = known(p.tier, `${where}: tier`);
      const days = parseDays(p.days, where);
      const fromMin = p.from === undefined ? 0 : minuteOfDay(p.from, "from", where);
      const toMin = p.to === undefined ? 1440 : minuteOfDay(p.to, "to", where);
      if (fromMin === toMin) throw new Error(`${where}: "from" and "to" are the same time`);
      let months: Set<number> | null = null;
      if (p.months !== undefined) {
        if (!Array.isArray(p.months) || p.months.length === 0 || p.months.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) {
          throw new Error(`${where}: "months" must be a list of numbers from 1 to 12`);
        }
        months = new Set(p.months as number[]);
      }
      if (fromMin < toMin) periods.push({ tier, days, fromMin, toMin, months });
      else {
        // wraps midnight: split into [from, 24:00) and [00:00, to), each on its own calendar day
        periods.push({ tier, days, fromMin, toMin: 1440, months });
        if (toMin > 0) periods.push({ tier, days, fromMin: 0, toMin, months });
      }
    });
  }

  const holidays = new Set<string>();
  if (raw.holidays !== undefined) {
    if (!Array.isArray(raw.holidays)) throw new Error('tou: "holidays" must be a list of dates such as 2026-12-25');
    for (const h of raw.holidays) holidays.add(holidayKey(h, "tou holidays"));
  }
  if (raw.show_on_chart !== undefined && typeof raw.show_on_chart !== "boolean") {
    throw new Error('tou: "show_on_chart" must be true or false');
  }
  return {
    tiers,
    defaultTier,
    holidayTier,
    holidays,
    periods,
    showOnChart: raw.show_on_chart !== false,
  };
}

// --- which tier, when ------------------------------------------------------

interface LocalMoment {
  dateKey: string;
  weekday: number;
  month: number;
  msOfDay: number;
}

const p2 = (n: number): string => String(n).padStart(2, "0");

function localMoment(utcMs: number, offsetMs: number): LocalMoment {
  const d = new Date(utcMs + offsetMs);
  return {
    dateKey: `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`,
    weekday: d.getUTCDay(),
    month: d.getUTCMonth() + 1,
    msOfDay: ((d.getUTCHours() * 60 + d.getUTCMinutes()) * 60 + d.getUTCSeconds()) * 1000 + d.getUTCMilliseconds(),
  };
}

function tierOf(s: TouSchedule, m: LocalMoment): string {
  if (s.holidays.has(m.dateKey)) return s.holidayTier;
  const minute = m.msOfDay / 60_000;
  for (const p of s.periods) {
    if (!p.days.has(m.weekday)) continue;
    if (p.months && !p.months.has(m.month)) continue;
    if (minute >= p.fromMin && minute < p.toMin) return p.tier;
  }
  return s.defaultTier;
}

/** Minute-of-day boundaries at which anything can change, ascending, always including 0 and 1440. */
function breakpoints(s: TouSchedule): number[] {
  const set = new Set<number>([0, 1440]);
  for (const p of s.periods) {
    set.add(p.fromMin);
    set.add(p.toMin);
  }
  return [...set].sort((a, b) => a - b);
}

/** The tier in force at one instant. */
export function tierAt(s: TouSchedule, utcMs: number, offsetOf: (utcMs: number) => number): string {
  return tierOf(s, localMoment(utcMs, offsetOf(utcMs)));
}

/** First instant in (lo, hi] whose offset differs from `off`; offsetOf(lo) === off and offsetOf(hi) !== off. */
function firstOffsetChange(lo: number, hi: number, off: number, offsetOf: (utcMs: number) => number): number {
  let a = lo;
  let b = hi;
  while (b - a > 1) {
    const mid = Math.floor((a + b) / 2);
    if (offsetOf(mid) === off) a = mid;
    else b = mid;
  }
  return b;
}

/**
 * Cut `range` into consecutive spans, each in one tier. Spans tile the range exactly
 * (no gap, no overlap) and adjacent spans of the same tier are merged.
 */
export function splitByTier(
  range: TimeRange,
  schedule: TouSchedule,
  offsetOf: (utcMs: number) => number,
): TierSpan[] {
  const out: TierSpan[] = [];
  const bps = breakpoints(schedule);
  let t = range.startMs;
  let guard = 0;
  while (t < range.endMs && guard++ < 200_000) {
    const off = offsetOf(t);
    const m = localMoment(t, off);
    const tier = tierOf(schedule, m);
    // Next moment a period could start or end (a holiday is one tier all day, but cutting at the
    // same points is harmless because adjacent spans of one tier merge).
    const next = bps.find((b) => b * 60_000 > m.msOfDay) ?? 1440;
    let end = t + (next * 60_000 - m.msOfDay);
    if (end > range.endMs) end = range.endMs;
    if (offsetOf(end) !== off) end = firstOffsetChange(t, end, off, offsetOf); // a DST change inside the step
    if (!(end > t)) end = t + 1; // cannot happen; never loop forever
    const last = out[out.length - 1];
    if (last && last.tier === tier && last.endMs === t) last.endMs = end;
    else out.push({ tier, startMs: t, endMs: end });
    t = end;
  }
  return out;
}

// --- splitting an energy figure by tier ------------------------------------

/** Watt-ms of a constant level or a straight ramp over [a, b] inside a segment [s0, s1] (w0 at s0, w1 at s1). */
function overlapWattMs(s0: number, s1: number, w0: number, w1: number, a: number, b: number): number {
  const lo = Math.max(s0, a);
  const hi = Math.min(s1, b);
  if (!(hi > lo)) return 0;
  if (w0 === w1) return w0 * (hi - lo);
  const at = (t: number): number => w0 + ((w1 - w0) * (t - s0)) / (s1 - s0);
  return ((at(lo) + at(hi)) / 2) * (hi - lo);
}

/**
 * How much of the energy (known segments plus bridged ramps) fell in each tier.
 * `spans` come from splitByTier for the same range.
 */
export function tierEnergy(
  segments: readonly Segment[],
  ramps: readonly Ramp[],
  spans: readonly TierSpan[],
): TierEnergy[] {
  const acc = new Map<string, { valueMs: number; ms: number }>();
  for (const sp of spans) if (!acc.has(sp.tier)) acc.set(sp.tier, { valueMs: 0, ms: 0 });
  const add = (tier: string, valueMs: number, ms: number): void => {
    const a = acc.get(tier)!;
    a.valueMs += valueMs;
    a.ms += ms;
  };
  for (const sp of spans) {
    for (const seg of segments) {
      if (seg.endMs <= sp.startMs) continue;
      if (seg.startMs >= sp.endMs) break; // segments are ascending
      add(sp.tier, overlapWattMs(seg.startMs, seg.endMs, seg.value, seg.value, sp.startMs, sp.endMs),
        Math.min(seg.endMs, sp.endMs) - Math.max(seg.startMs, sp.startMs));
    }
    for (const r of ramps) {
      if (r.endMs <= sp.startMs) continue;
      if (r.startMs >= sp.endMs) break;
      add(sp.tier, overlapWattMs(r.startMs, r.endMs, r.w0, r.w1, sp.startMs, sp.endMs),
        Math.min(r.endMs, sp.endMs) - Math.max(r.startMs, sp.startMs));
    }
  }
  return [...acc.entries()]
    .filter(([, v]) => v.ms > 0)
    .map(([tier, v]) => ({ tier, kwh: v.valueMs / WATT_MS_PER_KWH, seconds: v.ms / 1000 }));
}

/** Add up the per-tier energy of several results (ranges of one series), keeping first-seen tier order. */
export function sumTierEnergy(lists: ReadonlyArray<readonly TierEnergy[] | undefined>): TierEnergy[] | undefined {
  if (lists.every((l) => l === undefined)) return undefined;
  const acc = new Map<string, TierEnergy>();
  for (const list of lists) {
    for (const t of list ?? []) {
      const cur = acc.get(t.tier);
      if (cur) acc.set(t.tier, { tier: t.tier, kwh: cur.kwh + t.kwh, seconds: cur.seconds + t.seconds });
      else acc.set(t.tier, { ...t });
    }
  }
  return [...acc.values()];
}

// --- cost ------------------------------------------------------------------

export interface TouCostLine {
  tier: string;
  name: string;
  kwh: number;
  rate: number;
  cost: number;
}

export interface TouCost {
  total: number;
  lines: TouCostLine[];
}

/** Price per-tier energy at the schedule's rates. Null when there is nothing to price. */
export function touCost(tiers: readonly TierEnergy[] | undefined, schedule: TouSchedule): TouCost | null {
  if (!tiers || tiers.length === 0) return null;
  const lines: TouCostLine[] = [];
  for (const t of tiers) {
    const def = schedule.tiers.get(t.tier);
    if (!def || !Number.isFinite(t.kwh)) return null;
    lines.push({ tier: t.tier, name: def.name, kwh: t.kwh, rate: def.rate, cost: t.kwh * def.rate });
  }
  return { total: lines.reduce((sum, l) => sum + l.cost, 0), lines };
}

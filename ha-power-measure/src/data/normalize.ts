// Home Assistant wire formats -> canonical model (epoch ms, value).
// This is the ONLY place that knows about seconds-vs-milliseconds and the
// compressed history field names. A unit mistake here would make energy wrong
// by 1000x, so it is defensive and heavily tested.

import { parseValue } from "../math/units";
import type { MeanBin, ValueState } from "./types";

/** Anything below this is certainly epoch SECONDS (1e11 ms is March 1973). */
const SECONDS_CUTOFF = 1e11;

/**
 * Normalize an epoch value that may be seconds (history `lu`/`lc`) or
 * milliseconds (statistics `start`/`end`), or an ISO string (non-compact
 * history), into integer epoch milliseconds. Returns null if unusable.
 */
export function normalizeEpochMs(value: unknown): number | null {
  let ms: number;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    ms = value < SECONDS_CUTOFF ? value * 1000 : value;
  } else if (typeof value === "string") {
    if (value.trim() === "") return null;
    const asNumber = Number(value);
    if (Number.isFinite(asNumber)) {
      ms = asNumber < SECONDS_CUTOFF ? asNumber * 1000 : asNumber;
    } else {
      ms = Date.parse(value);
      if (!Number.isFinite(ms)) return null;
    }
  } else {
    return null;
  }
  return Math.round(ms);
}

interface RawHistoryRow {
  s?: unknown;
  state?: unknown;
  lu?: unknown;
  lc?: unknown;
  last_updated?: unknown;
  last_changed?: unknown;
}

/**
 * Normalize one entity's history rows.
 *
 * Compact format: { s, lu, lc? } where `lc` is present INSTEAD of `lu` when the
 * two are equal. Non-compact: { state, last_updated, last_changed }.
 * Rows without a usable timestamp are dropped; rows with a non-numeric state
 * become `value: null` (unknown / unavailable), which ends coverage.
 */
export function normalizeRawHistory(rows: unknown, unitFactor: number): ValueState[] {
  if (!Array.isArray(rows)) return [];
  const out: ValueState[] = [];
  for (const item of rows as RawHistoryRow[]) {
    if (item === null || typeof item !== "object") continue;
    const timeMs = normalizeEpochMs(item.lu ?? item.lc ?? item.last_updated ?? item.last_changed);
    if (timeMs === null) continue;
    out.push({ timeMs, value: parseValue(item.s ?? item.state, unitFactor) });
  }
  return out;
}

interface StatisticRow {
  start?: unknown;
  end?: unknown;
  mean?: unknown;
  min?: unknown;
  max?: unknown;
}

/** Normalize `recorder/statistics_during_period` rows (types `mean`, `min`, `max`). */
export function normalizeStatistics(
  rows: unknown,
  source: MeanBin["source"],
  unitFactor: number,
): MeanBin[] {
  if (!Array.isArray(rows)) return [];
  const out: MeanBin[] = [];
  for (const item of rows as StatisticRow[]) {
    if (item === null || typeof item !== "object") continue;
    const startMs = normalizeEpochMs(item.start);
    const endMs = normalizeEpochMs(item.end);
    if (startMs === null || endMs === null || endMs <= startMs) continue;
    out.push({
      startMs,
      endMs,
      meanValue: parseValue(item.mean, unitFactor),
      minValue: parseValue(item.min, unitFactor),
      maxValue: parseValue(item.max, unitFactor),
      source,
    });
  }
  return out;
}

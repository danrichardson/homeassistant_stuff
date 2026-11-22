// Read-only Home Assistant WebSocket access via the card's existing, already
// authenticated `hass.callWS`. No second socket, no token, no writes.
//
// Wire shapes are taken from Home Assistant's frontend/core source and MUST be
// confirmed against the target instance (docs/VALIDATION.md).

import { normalizeRawHistory, normalizeStatistics } from "./normalize";
import type { MeanBin, ValueState, TimeRange } from "./types";

export interface HassLike {
  callWS<T>(message: Record<string, unknown>): Promise<T>;
  states: Record<
    string,
    { state: string; attributes: Record<string, unknown>; last_updated?: string } | undefined
  >;
  locale?: { language?: string; time_zone?: string };
  entities?: Record<string, { display_precision?: number | null } | undefined>;
  config?: { time_zone?: string; unit_system?: Record<string, string> };
}

/**
 * Recorder history for several entities over [start, end] in ONE request.
 *
 * `include_start_time_state` makes HA return the state in force at `start`
 * (stamped at `start`), which is the anchor sample-and-hold integration needs.
 * If an entity had no state before `start`, there is simply no anchor and the
 * leading part of the range is reported as uncovered. `factors` converts each
 * entity's unit to value.
 */
export async function fetchRawHistoryMany(
  hass: HassLike,
  entityIds: readonly string[],
  range: TimeRange,
  factors: Readonly<Record<string, number>>,
): Promise<Record<string, ValueState[]>> {
  const result = await hass.callWS<Record<string, unknown[]>>({
    type: "history/history_during_period",
    start_time: new Date(range.startMs).toISOString(),
    end_time: new Date(range.endMs).toISOString(),
    entity_ids: [...entityIds],
    include_start_time_state: true,
    significant_changes_only: false,
    minimal_response: true,
    no_attributes: true,
  });
  const out: Record<string, ValueState[]> = {};
  for (const id of entityIds) out[id] = normalizeRawHistory(result?.[id], factors[id] ?? 1);
  return out;
}

/** Mean-power statistics bins (`5minute` short-term or `hour` long-term) for several entities. */
export async function fetchStatisticsMany(
  hass: HassLike,
  entityIds: readonly string[],
  range: TimeRange,
  period: "5minute" | "hour",
  factors: Readonly<Record<string, number>>,
): Promise<Record<string, MeanBin[]>> {
  const result = await hass.callWS<Record<string, unknown[]>>({
    type: "recorder/statistics_during_period",
    start_time: new Date(range.startMs).toISOString(),
    end_time: new Date(range.endMs).toISOString(),
    statistic_ids: [...entityIds],
    period,
    types: ["mean", "min", "max"],
  });
  const source = period === "5minute" ? "statistics_5minute" : "statistics_hour";
  const out: Record<string, MeanBin[]> = {};
  for (const id of entityIds) out[id] = normalizeStatistics(result?.[id], source, factors[id] ?? 1);
  return out;
}

export async function fetchRawHistory(
  hass: HassLike,
  entityId: string,
  range: TimeRange,
  unitFactor: number,
): Promise<ValueState[]> {
  return (await fetchRawHistoryMany(hass, [entityId], range, { [entityId]: unitFactor }))[entityId] ?? [];
}

export async function fetchStatisticsBins(
  hass: HassLike,
  entityId: string,
  range: TimeRange,
  period: "5minute" | "hour",
  unitFactor: number,
): Promise<MeanBin[]> {
  return (await fetchStatisticsMany(hass, [entityId], range, period, { [entityId]: unitFactor }))[entityId] ?? [];
}

/** Small friendly-error mapping so the UI never shows a raw stack or payload. */
export function describeFetchError(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  const message = (err as { message?: unknown } | null)?.message;
  if (code === "unauthorized" || code === 401 || code === 403) {
    return "Not permitted to read this entity's history.";
  }
  if (code === "not_found" || code === "unknown_command") {
    return "Home Assistant history is not available (is the recorder loaded?).";
  }
  if (code === "timeout" || code === 4) return "Home Assistant took too long to answer.";
  if (typeof message === "string" && message.length > 0 && message.length < 200) {
    return `Could not load history: ${message}`;
  }
  return "Could not load history from Home Assistant.";
}

// Coverage and uncertainty policy: turns a raw integration (of a rate or a level) or a counter
// into a QuantityResult with an honest quality label. See docs/DATA-SEMANTICS.md.

import { counterTierEnergy, type CounterCore } from "../math/counter";
import type { IntegrationCore } from "../math/integrate";
import { sumTierEnergy, tierEnergy, type TierSpan } from "../math/tou";
import { WATT_MS_PER_KWH, type UnitInfo } from "../math/units";
import type { DataQuality, DataSource, GapInterval, QuantityResult, TimeRange } from "./types";

/** Finer fidelity sorts first. Used only to break ties. */
const FIDELITY_RANK: Record<DataSource, number> = {
  raw: 0,
  statistics_5minute: 1,
  statistics_hour: 2,
};

/**
 * The rough pass/fail: bridged (interpolated) time may be at most this share of the
 * selected range for the result to count as reliable. Deliberately simple, not science.
 */
export const MAX_FILLED_FRACTION = 0.2;

/**
 * Bridged time below this share of the range is not worth a word: no note, no "~". A 3 second hole in a
 * three hour range changes nothing a reader can see.
 */
export const NEGLIGIBLE_FILLED_FRACTION = 0.01;

const normZero = (n: number): number => (n === 0 ? 0 : n);

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** "45 s", "12 min", "1 h 05 min": enough for a note, no UI dependencies. */
function shortDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} h` : `${h} h ${String(rest).padStart(2, "0")} min`;
}

/** A result for a range with nothing to go on. This is "no data", never zero. */
function unavailable(
  range: TimeRange,
  info: UnitInfo,
  gaps: GapInterval[],
  message: string,
  durationSeconds = (range.endMs - range.startMs) / 1000,
): QuantityResult {
  return {
    range,
    info,
    signedQty: null,
    consumptionQty: null,
    averageValue: null,
    minValue: null,
    maxValue: null,
    firstValue: null,
    lastValue: null,
    durationSeconds,
    coveredSeconds: 0,
    coverageRatio: 0,
    source: null,
    quality: "unavailable",
    warnings: [message],
    calculatedFrom: 0,
    filledSeconds: 0,
    filledGaps: [],
    unfilledSeconds: durationSeconds,
    reliable: false,
    partialBins: false,
    gaps,
  };
}

/** What a missing stretch of a kind of series is called in a note. */
const NOTHING_FOR: Record<UnitInfo["kind"], string> = {
  rate: "No readings cover this range.",
  level: "No readings cover this range.",
  counter: "No counter readings cover this range.",
};

export function buildQuantityResult(
  range: TimeRange,
  core: IntegrationCore,
  source: DataSource,
  info: UnitInfo,
  /** Time-of-use spans for this range (from splitByTier); omit when no schedule is configured. */
  spans?: readonly TierSpan[],
): QuantityResult {
  const durationMs = range.endMs - range.startMs;
  const warnings: string[] = [];

  if (!(core.coveredMs > 0)) return unavailable(range, info, core.gaps, NOTHING_FOR[info.kind]);

  // Known time plus bridged time is what the figure represents.
  const representedMs = core.coveredMs + core.filledMs;
  const valueMs = core.valueMs + core.filledValueMs;
  const full = core.unfilledMs <= 1e-6; // every millisecond is known or bridged
  const coverageRatio = full ? 1 : Math.min(1, representedMs / durationMs);
  const filledFraction = core.filledMs / durationMs;
  const reliable = full && filledFraction <= MAX_FILLED_FRACTION;

  const isLevel = info.kind === "level";
  const signedQty = isLevel ? null : normZero(valueMs / (info.unitMsPerQty ?? WATT_MS_PER_KWH));
  const averageValue = normZero(valueMs / representedMs);
  const hasNegative = core.minValue < 0;

  if (filledFraction >= NEGLIGIBLE_FILLED_FRACTION) {
    const n = core.filledGaps.length;
    warnings.push(
      `Filled ${plural(n, "gap")} (${shortDuration(core.filledMs / 1000)}) by interpolating between the readings on either side.` +
        (reliable
          ? ""
          : ` That is more than ${Math.round(MAX_FILLED_FRACTION * 100)}% of the range, so treat this as a rough estimate.`),
    );
  }
  let quality: DataQuality;
  if (!full) {
    quality = "partial";
    warnings.push(
      `Incomplete history: ${Math.round(coverageRatio * 100)}% covered. ` +
        (isLevel
          ? "Values are for the known time only."
          : `The ${info.qtyLabel.toLowerCase()} is for the known time only; missing time is not counted as zero.`),
    );
  } else {
    quality = source === "raw" ? "complete" : "estimated";
  }
  if (core.partialBins) {
    warnings.push("Selection edges fall inside a statistics bin; its mean is assumed uniform.");
  }
  if (hasNegative && !isLevel) {
    warnings.push(`Negative readings present: showing the net ${info.qtyLabel.toLowerCase()}, not consumption.`);
  }

  const first = core.segments[0];
  const last = core.segments[core.segments.length - 1];
  return {
    range,
    info,
    signedQty,
    consumptionQty: isLevel ? null : hasNegative ? null : signedQty,
    averageValue,
    minValue: Number.isFinite(core.minValue) ? core.minValue : null,
    maxValue: Number.isFinite(core.maxValue) ? core.maxValue : null,
    firstValue: first ? first.value : null,
    lastValue: last ? last.value : null,
    durationSeconds: durationMs / 1000,
    coveredSeconds: core.coveredMs / 1000,
    coverageRatio,
    source,
    quality,
    warnings,
    calculatedFrom: core.contributors,
    filledSeconds: core.filledMs / 1000,
    filledGaps: core.filledGaps,
    unfilledSeconds: core.unfilledMs / 1000,
    reliable,
    partialBins: core.partialBins,
    gaps: core.gaps,
    ...(spans && !isLevel && info.isEnergy ? { tiers: tierEnergy(core.segments, core.filledRamps, spans) } : {}),
  };
}

/** The result of measuring a COUNTER over a range (always from recorder history). */
export function buildCounterResult(
  range: TimeRange,
  core: CounterCore,
  info: UnitInfo,
  spans?: readonly TierSpan[],
): QuantityResult {
  const durationMs = range.endMs - range.startMs;
  const gaps = [...core.filledGaps, ...core.unfilledGaps].sort((x, y) => x.startMs - y.startMs);
  if (!(core.knownTo > core.knownFrom) || core.contributors === 0) {
    return unavailable(range, info, gaps, NOTHING_FOR.counter);
  }
  const representedMs = core.knownTo - core.knownFrom;
  const full = core.unfilledMs <= 1e-6;
  const filledFraction = core.filledMs / durationMs;
  const reliable = full && filledFraction <= MAX_FILLED_FRACTION;
  const coverageRatio = full ? 1 : Math.min(1, representedMs / durationMs);
  const warnings: string[] = [];
  if (filledFraction >= NEGLIGIBLE_FILLED_FRACTION) {
    warnings.push(
      `Filled ${plural(core.filledGaps.length, "gap")} (${shortDuration(core.filledMs / 1000)}) by interpolating between the readings on either side.` +
        (reliable ? "" : ` That is more than ${Math.round(MAX_FILLED_FRACTION * 100)}% of the range, so treat this as a rough estimate.`),
    );
  }
  let quality: DataQuality = "complete";
  if (!full) {
    quality = "partial";
    warnings.push(
      `Incomplete history: ${Math.round(coverageRatio * 100)}% covered. The increase is for the known time only.`,
    );
  }
  if (core.resets > 0) {
    warnings.push(
      `The counter reset ${core.resets === 1 ? "once" : `${core.resets} times`} in this range; each reset is counted as a restart from zero.`,
    );
  }
  if (core.hasDecrease) {
    warnings.push("The counter went down at some point, so this is the net change, not a total.");
  }
  const hours = representedMs / 3_600_000;
  // Mean rate of increase: watts for an energy counter (so it reads like a power sensor), else per hour.
  const perHour = hours > 0 ? core.delta / hours : null;
  const averageValue = perHour === null ? null : normZero(info.isEnergy ? perHour * 1000 : perHour);
  return {
    range,
    info,
    signedQty: normZero(core.delta),
    consumptionQty: core.hasDecrease || core.delta < 0 ? null : normZero(core.delta),
    averageValue,
    minValue: null,
    maxValue: null,
    firstValue: null,
    lastValue: null,
    durationSeconds: durationMs / 1000,
    coveredSeconds: core.coveredMs / 1000,
    coverageRatio,
    source: "raw",
    quality,
    warnings,
    calculatedFrom: core.contributors,
    filledSeconds: core.filledMs / 1000,
    filledGaps: core.filledGaps,
    unfilledSeconds: core.unfilledMs / 1000,
    reliable,
    partialBins: false,
    gaps,
    ...(spans && info.isEnergy ? { tiers: counterTierEnergy(core, spans) } : {}),
  };
}

/**
 * Add up the results of SEVERAL selected ranges of ONE series (disjoint, so nothing is
 * counted twice). Different series are never combined here or anywhere else.
 *
 *  - a total (energy, volume, increase) is the sum; the average is over the time it represents
 *  - a range with no usable data contributes nothing and counts as unknown time, so the
 *    total is "partial" and the (i) turns orange rather than quietly under-reporting
 *  - consumption (cost-eligible) only when every contributing range had none going the wrong way
 *  - a level has no total: its average is time-weighted, its extremes are the extremes of all ranges
 *  - the source is the coarsest one used; `sourceLabel` lists them all
 */
export function combineResults(results: readonly QuantityResult[]): QuantityResult {
  if (results.length === 0) throw new RangeError("combineResults needs at least one result");
  if (results.length === 1) return results[0]!;
  const parts = [...results].sort((a, b) => a.range.startMs - b.range.startMs);
  const info = parts[0]!.info;
  const usable = parts.filter((r) => r.quality !== "unavailable" && r.averageValue !== null);
  const hull: TimeRange = {
    startMs: Math.min(...parts.map((r) => r.range.startMs)),
    endMs: Math.max(...parts.map((r) => r.range.endMs)),
  };
  const durationSeconds = parts.reduce((sum, r) => sum + r.durationSeconds, 0);
  const sum = (pick: (r: QuantityResult) => number): number => parts.reduce((t, r) => t + pick(r), 0);
  const warnings: string[] = [];
  parts.forEach((r, i) => {
    for (const w of r.warnings) warnings.push(`Range ${i + 1}: ${w}`);
  });

  if (usable.length === 0) {
    return {
      ...unavailable(hull, info, parts.flatMap((r) => r.gaps), NOTHING_FOR[info.kind].replace("range", "ranges"), durationSeconds),
      warnings: warnings.length > 0 ? warnings : [NOTHING_FOR[info.kind].replace("range", "ranges")],
      parts,
    };
  }

  const isLevel = info.kind === "level";
  const total = isLevel ? null : usable.reduce((t, r) => t + (r.signedQty as number), 0);
  const consumption = isLevel || !usable.every((r) => r.consumptionQty !== null)
    ? null
    : usable.reduce((t, r) => t + (r.consumptionQty as number), 0);
  const representedSeconds = (r: QuantityResult): number => r.coveredSeconds + r.filledSeconds;
  const represented = usable.reduce((t, r) => t + representedSeconds(r), 0);
  const weighted = usable.reduce((t, r) => t + (r.averageValue as number) * representedSeconds(r), 0);
  const allKnown = usable.length === parts.length && parts.every((r) => r.unfilledSeconds <= 1e-6);
  const coverageRatio = allKnown ? 1 : Math.min(1, represented / durationSeconds);
  const coarsest = usable.reduce<DataSource>(
    (worst, r) => (FIDELITY_RANK[r.source as DataSource] > FIDELITY_RANK[worst] ? (r.source as DataSource) : worst),
    "raw",
  );
  let quality: DataQuality;
  if (!allKnown) quality = "partial";
  else quality = usable.every((r) => r.quality === "complete") ? "complete" : "estimated";
  if (usable.length < parts.length) {
    const missing = parts.length - usable.length;
    warnings.unshift(`${plural(missing, "range")} had no data and ${missing === 1 ? "is" : "are"} not counted as zero.`);
  }
  const mins = usable.map((r) => r.minValue).filter((v): v is number => v !== null);
  const maxs = usable.map((r) => r.maxValue).filter((v): v is number => v !== null);

  return {
    range: hull,
    info,
    signedQty: total === null ? null : normZero(total),
    consumptionQty: consumption === null ? null : normZero(consumption),
    averageValue: represented > 0 ? normZero(weighted / represented) : null,
    minValue: mins.length > 0 ? Math.min(...mins) : null,
    maxValue: maxs.length > 0 ? Math.max(...maxs) : null,
    firstValue: usable[0]!.firstValue,
    lastValue: usable[usable.length - 1]!.lastValue,
    durationSeconds,
    coveredSeconds: sum((r) => r.coveredSeconds),
    coverageRatio,
    source: coarsest,
    quality,
    warnings,
    calculatedFrom: sum((r) => r.calculatedFrom),
    filledSeconds: sum((r) => r.filledSeconds),
    filledGaps: parts.flatMap((r) => r.filledGaps),
    unfilledSeconds: sum((r) => r.unfilledSeconds),
    reliable: parts.every((r) => r.reliable),
    partialBins: parts.some((r) => r.partialBins),
    gaps: parts.flatMap((r) => r.gaps),
    parts,
    ...(usable.some((r) => r.tiers) ? { tiers: sumTierEnergy(usable.map((r) => r.tiers)) } : {}),
  };
}

/**
 * Choose among results computed from different sources for the SAME range.
 *
 *  1. Hourly means are used ONLY when neither raw nor 5-minute has any usable data
 *     (the range is older than raw / short-term retention). An hourly mean says
 *     nothing about a gap inside its hour, so it must never replace real finer data.
 *  2. Among the rest, results that represent the WHOLE range (nothing left unknown)
 *     win. Of those, a reliable one beats an unreliable one, then the finer source wins.
 *  3. Otherwise the greatest coverage wins; ties go to the finer source.
 *
 * The choice never looks at the values themselves, so it cannot drift toward the
 * numerically largest answer. Unavailable results lose to anything usable.
 */
export function pickBestResult(results: readonly QuantityResult[]): QuantityResult | null {
  const usable = results.filter((r) => r.source !== null && r.quality !== "unavailable");
  if (usable.length === 0) return results[0] ?? null;
  const rank = (r: QuantityResult): number => FIDELITY_RANK[r.source as DataSource];
  const fine = usable.filter((r) => r.source !== "statistics_hour");
  const pool = fine.length > 0 ? fine : usable;
  const whole = pool.filter((r) => r.unfilledSeconds <= 1e-6);
  if (whole.length > 0) {
    return [...whole].sort((x, y) => Number(!x.reliable) - Number(!y.reliable) || rank(x) - rank(y))[0] ?? null;
  }
  return (
    [...pool].sort((x, y) => y.coverageRatio - x.coverageRatio || rank(x) - rank(y))[0] ?? null
  );
}

export function sourceLabel(result: QuantityResult): string {
  if (result.parts) {
    const labels = [...new Set(result.parts.map((p) => sourceLabel(p)).filter((l) => l !== "no data"))];
    if (labels.length > 1) return labels.join(" + ");
    if (labels.length === 1) return labels[0]!;
  }
  switch (result.source) {
    case "raw":
      return "Recorder history";
    case "statistics_5minute":
      return "5-minute statistics";
    case "statistics_hour":
      return "hourly statistics";
    default:
      return "no data";
  }
}

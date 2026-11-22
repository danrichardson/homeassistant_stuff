// Orchestrates one measurement: pick the best source for a range and compute.
// Dependencies are injected so this stays testable without Home Assistant.

import { integrateCounter } from "../math/counter";
import { emptyCore, integrateStates } from "../math/integrate";
import { integrateMeanBins } from "../math/integrate-statistics";
import { buildCounterResult, buildQuantityResult, combineResults, pickBestResult } from "./coverage";
import type { TierSpan } from "../math/tou";
import type { UnitInfo } from "../math/units";
import type { QuantityResult, MeanBin, ValueState, TimeRange } from "./types";

export interface MeasureDeps {
  /** How the series is measured (rate, level or counter) and in which units. */
  info: UnitInfo;
  /** Counters only: a decrease is a reset (Home Assistant's total_increasing) rather than a real drop. */
  resetOnDecrease?: boolean;
  /** Raw states covering `range` (with an anchor at/before range.startMs if one exists). */
  getRaw(range: TimeRange): Promise<ValueState[]>;
  getBins(range: TimeRange, period: "5minute" | "hour"): Promise<MeanBin[]>;
  /** Optional: the time-of-use tier spans of a range. When given, results carry energy per tier. */
  tierSpans?(range: TimeRange): TierSpan[];
}

export interface MeasureOutcome {
  best: QuantityResult;
  /** Every source that was actually computed, finest first (for the debug drawer). */
  tried: QuantityResult[];
}

/**
 * Policy (docs/DATA-SEMANTICS.md):
 *  1. Raw history. If it covers the whole range, stop: finest source, full coverage.
 *  2. Otherwise 5-minute statistics. If they cover everything, stop.
 *  3. Hourly statistics only if raw and 5-minute produced NO usable data.
 *  4. Of everything computed, pickBestResult() decides (never by kWh magnitude).
 * A source whose fetch fails is skipped; if all fail the last error is thrown.
 */
export async function measureRange(range: TimeRange, deps: MeasureDeps): Promise<MeasureOutcome> {
  if (deps.info.kind === "counter") return measureCounter(range, deps);
  const tried: QuantityResult[] = [];
  let lastError: unknown = null;
  let anySucceeded = false;
  const spans = deps.tierSpans?.(range);

  // Good enough to stop: the whole range is represented AND it passed the rough reliability check.
  // A raw result that is mostly interpolated is not good enough; try the next source.
  const settle = (): MeasureOutcome | null => {
    const best = pickBestResult(tried);
    return best && best.unfilledSeconds <= 1e-6 && best.reliable ? { best, tried } : null;
  };

  try {
    const states = await deps.getRaw(range);
    anySucceeded = true;
    tried.push(buildQuantityResult(range, integrateStates(states, range), "raw", deps.info, spans));
    const done = settle();
    if (done) return done;
  } catch (err) {
    lastError = err;
  }

  for (const period of ["5minute", "hour"] as const) {
    // Hourly means are a last resort for ranges with NO finer data. If raw or
    // 5-minute statistics have anything, keep them (with their gap warning).
    if (period === "hour" && tried.some((r) => r.quality !== "unavailable")) break;
    try {
      const bins = await deps.getBins(range, period);
      anySucceeded = true;
      tried.push(
        buildQuantityResult(
          range,
          integrateMeanBins(bins, range),
          period === "5minute" ? "statistics_5minute" : "statistics_hour",
          deps.info,
          spans,
        ),
      );
      const done = settle();
      if (done) return done;
    } catch (err) {
      lastError = err;
    }
  }

  if (!anySucceeded) throw lastError ?? new Error("No data source available");
  const best = pickBestResult(tried);
  if (!best) throw lastError ?? new Error("No result");
  return { best, tried };
}

/**
 * A counter is measured from recorder history only (statistics sums are not used): the increase is the
 * difference of its cumulative value at the two ends, see math/counter.ts.
 */
async function measureCounter(range: TimeRange, deps: MeasureDeps): Promise<MeasureOutcome> {
  const states = await deps.getRaw(range);
  const core = integrateCounter(states, range, { resetOnDecrease: deps.resetOnDecrease ?? false });
  const best = buildCounterResult(range, core, deps.info, deps.tierSpans?.(range));
  return { best, tried: [best] };
}

/**
 * Measure several (disjoint) ranges of ONE series and add them up. Each range picks its own best
 * source. A range that cannot be loaded counts as unknown time (never as 0), so the total is
 * flagged partial; only if every range fails does this throw.
 */
export async function measureRanges(ranges: readonly TimeRange[], deps: MeasureDeps): Promise<MeasureOutcome> {
  if (ranges.length === 0) throw new RangeError("No ranges to measure");
  if (ranges.length === 1) return measureRange(ranges[0]!, deps);
  const settled = await Promise.allSettled(ranges.map((r) => measureRange(r, deps)));
  const ok = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  if (ok.length === 0) {
    const first = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    throw first?.reason ?? new Error("No data source available");
  }
  const results = settled.map((s, i): QuantityResult => {
    if (s.status === "fulfilled") return s.value.best;
    const empty = buildQuantityResult(ranges[i]!, emptyCore(), "raw", deps.info);
    return { ...empty, warnings: ["History could not be loaded for this range."] };
  });
  return { best: combineResults(results), tried: ok.flatMap((o) => o.tried) };
}

/** Drop results from superseded requests: only the newest generation may apply. */
export function createLatestGuard(): { next(): number; isCurrent(token: number): boolean } {
  let current = 0;
  return {
    next: () => ++current,
    isCurrent: (token) => token === current,
  };
}

// Integration over recorder statistics bins (time-weighted MEAN power).
// Pure, like integrate.ts.

import type { MeanBin, TimeRange } from "../data/types";
import type { Segment } from "./gaps";
import { applyGapFill, assertValidRange, emptyCore, type IntegrationCore } from "./integrate";

/**
 * Integrate mean-power bins over the half-open range [A, B).
 *
 * For each bin [s, e) with a finite mean, the overlap with [A, B) contributes
 * mean * overlap. A bin that is only partly selected assumes its mean applies
 * uniformly to the selected part (an approximation, flagged via `partialBins`).
 *
 * - A missing bin or a null mean is uncovered time, never 0 W.
 * - Only `mean` is meaningful for power; callers must not substitute min/max/sum.
 * - Overlapping bins (corrupt input) are not double counted: each instant of
 *   time is attributed to at most one bin (the earlier-starting one wins).
 */
export function integrateMeanBins(
  bins: readonly MeanBin[],
  range: TimeRange,
): IntegrationCore {
  assertValidRange(range);
  const { startMs: a, endMs: b } = range;

  const usable = bins
    .filter((bin) => Number.isFinite(bin.startMs) && Number.isFinite(bin.endMs) && bin.endMs > bin.startMs)
    .sort((x, y) => x.startMs - y.startMs || x.endMs - y.endMs);

  const core = emptyCore();
  const segments: Segment[] = [];

  let claimedUntil = -Infinity; // time already attributed to an earlier bin
  for (const bin of usable) {
    const effStart = Math.max(bin.startMs, claimedUntil, a);
    const effEnd = Math.min(bin.endMs, b);
    claimedUntil = Math.max(claimedUntil, bin.endMs);
    const ms = effEnd - effStart;
    if (!(ms > 0)) continue;
    if (bin.meanValue === null || !Number.isFinite(bin.meanValue)) continue;

    segments.push({ startMs: effStart, endMs: effEnd, value: bin.meanValue });
    core.valueMs += bin.meanValue * ms;
    core.coveredMs += ms;
    core.contributors += 1;
    const lo = Number.isFinite(bin.minValue ?? Number.NaN) ? (bin.minValue as number) : bin.meanValue;
    const hi = Number.isFinite(bin.maxValue ?? Number.NaN) ? (bin.maxValue as number) : bin.meanValue;
    if (lo < core.minValue) core.minValue = lo;
    if (hi > core.maxValue) core.maxValue = hi;
    if (Math.max(bin.startMs, a) > bin.startMs || Math.min(bin.endMs, b) < bin.endMs) {
      core.partialBins = true;
    }
  }
  applyGapFill(core, a, b, segments);
  return core;
}

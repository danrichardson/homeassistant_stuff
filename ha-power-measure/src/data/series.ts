// Build DISPLAY points for the chart from normalized data. Display only: the
// energy math integrates the states / bins directly, never these points.

import type { ChartPoint } from "../chart/scales";
import { sortAndDedupe } from "../math/integrate";
import type { MeanBin, ValueState, TimeRange } from "./types";

/**
 * Display points for a series of states, as the mean of the HELD value in each
 * bucket (time-weighted), like HA's own statistics. A sensor that only reports on
 * change keeps its last value until the next report, so long flat stretches stay
 * flat instead of being drawn as slopes between sparse points. A bucket with no
 * known reading becomes a gap (one null point, not one per bucket).
 *
 * Display only: the energy math never sees these points.
 */
export function heldBucketPoints(
  states: readonly ValueState[],
  window: TimeRange,
  bucketMs: number,
): ChartPoint[] {
  const size = Math.max(1000, bucketMs);
  const sorted = sortAndDedupe(states);
  const segs: Array<{ s: number; e: number; w: number }> = [];
  for (let i = 0; i < sorted.length; i++) {
    const st = sorted[i]!;
    if (st.value === null) continue;
    const next = sorted[i + 1];
    const s = Math.max(st.timeMs, window.startMs);
    const e = Math.min(next ? next.timeMs : window.endMs, window.endMs);
    if (e > s) segs.push({ s, e, w: st.value });
  }
  const out: ChartPoint[] = [];
  let first = 0;
  for (let b0 = Math.floor(window.startMs / size) * size; b0 < window.endMs; b0 += size) {
    const a = Math.max(b0, window.startMs);
    const b = Math.min(b0 + size, window.endMs);
    if (b <= a) continue;
    while (first < segs.length && segs[first]!.e <= a) first++;
    let weighted = 0;
    let covered = 0;
    for (let j = first; j < segs.length && segs[j]!.s < b; j++) {
      const seg = segs[j]!;
      const ms = Math.min(seg.e, b) - Math.max(seg.s, a);
      if (ms > 0) {
        weighted += seg.w * ms;
        covered += ms;
      }
    }
    const t = Math.round((a + b) / 2);
    if (covered > 0) out.push({ t, v: weighted / covered });
    else if (out.length > 0 && out[out.length - 1]!.v !== null) out.push({ t, v: null });
  }
  return out;
}

/** One point per statistics bin at its midpoint (mean power); null means are line breaks. */
export function binsToPoints(bins: readonly MeanBin[]): ChartPoint[] {
  return [...bins]
    .sort((a, b) => a.startMs - b.startMs)
    .map((b) => ({ t: Math.round((b.startMs + b.endMs) / 2), v: b.meanValue }));
}

export function hasData(points: readonly ChartPoint[]): boolean {
  return points.some((p) => p.v !== null);
}

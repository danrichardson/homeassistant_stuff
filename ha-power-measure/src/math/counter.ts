// Counters: a running total (a kWh meter, a water meter, a "today" utility meter). What a user wants
// from a range is the INCREASE over it. Pure, like integrate.ts.
//
// The readings are unwrapped into one cumulative function C(t), then the increase over [A, B) is
// C(B) - C(A):
//  - between two readings C rises in a straight line (the increase is spread evenly over the interval),
//    including the interval that crosses the end of the range (its closing reading is used);
//  - after the last reading it holds (the recorder only writes a row when the value changes);
//  - a DECREASE is a reset when `resetOnDecrease` (HA's total_increasing): the new value is counted
//    as increase since the reset. For a plain `total` a decrease is a real, negative change;
//  - an unknown / unavailable stretch between two readings is bridged by the same straight line (and
//    reported as filled); unknown time at the start or end of the range stays unknown, never zero.

import type { GapInterval, TimeRange, ValueState } from "../data/types";
import { assertValidRange, sortAndDedupe } from "./integrate";
import type { TierEnergy, TierSpan } from "./tou";

export interface CounterCore {
  /** Increase over the known part of the range, in the counter's canonical unit (signed). */
  delta: number;
  /** Known time (readings on both sides, nothing unavailable), excluding bridged holes. */
  coveredMs: number;
  /** Unavailable stretches between two readings, bridged by interpolation. */
  filledMs: number;
  filledGaps: GapInterval[];
  /** Time at the start / end of the range with no reading to anchor on. */
  unfilledMs: number;
  unfilledGaps: GapInterval[];
  /** Readings that fall inside the range. */
  contributors: number;
  /** Resets handled inside the range. */
  resets: number;
  /** True when any reading-to-reading change inside the range was negative (only possible for `total`). */
  hasDecrease: boolean;
  /** The known window inside the range. */
  knownFrom: number;
  knownTo: number;
  /** C(t) for t inside the known window; null outside it. */
  valueAt: (timeMs: number) => number | null;
}

export function emptyCounterCore(range: TimeRange): CounterCore {
  return {
    delta: 0,
    coveredMs: 0,
    filledMs: 0,
    filledGaps: [],
    unfilledMs: range.endMs - range.startMs,
    unfilledGaps: [{ startMs: range.startMs, endMs: range.endMs }],
    contributors: 0,
    resets: 0,
    hasDecrease: false,
    knownFrom: range.startMs,
    knownTo: range.startMs,
    valueAt: () => null,
  };
}

interface Point {
  t: number;
  v: number;
  /** When a stretch of unavailable readings began just before this reading (a bridged hole), else null. */
  holeFrom: number | null;
  /** Cumulative (reset-unwrapped) value. */
  c: number;
}

export function integrateCounter(
  states: readonly ValueState[],
  range: TimeRange,
  opts: { resetOnDecrease: boolean },
): CounterCore {
  assertValidRange(range);
  const { startMs: a, endMs: b } = range;
  // Readings before the end, plus the first one at or after it: the increase is spread evenly between
  // readings, so the last interval needs the reading that closes it.
  const all = sortAndDedupe(states);
  const sorted = all.filter((s) => s.timeMs < b);
  const closing = all.find((s) => s.timeMs >= b);
  if (closing) sorted.push(closing);

  const points: Point[] = [];
  let unknownSince: number | null = null;
  for (const s of sorted) {
    if (s.value === null || !Number.isFinite(s.value)) {
      if (unknownSince === null) unknownSince = s.timeMs;
      continue;
    }
    points.push({ t: s.timeMs, v: s.value, holeFrom: points.length > 0 ? unknownSince : null, c: 0 });
    unknownSince = null;
  }
  if (points.length === 0) return emptyCounterCore(range);

  // Unwrap into a cumulative function.
  let resets = 0;
  let hasDecrease = false;
  const resetTimes: number[] = [];
  points[0]!.c = 0;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const cur = points[i]!;
    let inc = cur.v - prev.v;
    if (inc < 0) {
      if (opts.resetOnDecrease) {
        inc = cur.v; // reset: counting up again from zero
        resets += 1;
        resetTimes.push(cur.t);
      } else {
        hasDecrease = true;
      }
    }
    cur.c = prev.c + inc;
  }

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const endLimit = unknownSince ?? Number.POSITIVE_INFINITY; // a trailing unavailable stretch ends what we know
  const knownFrom = Math.max(a, first.t);
  const knownTo = Math.min(b, endLimit);
  if (!(knownTo > knownFrom)) return emptyCounterCore(range);

  const valueAt = (t: number): number | null => {
    if (t < first.t || t > knownTo) return null;
    if (t >= last.t) return last.c;
    // binary search for the last point at or before t
    let lo = 0;
    let hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (points[mid]!.t <= t) lo = mid;
      else hi = mid - 1;
    }
    const p0 = points[lo]!;
    const p1 = points[lo + 1]!;
    if (t === p0.t || p1.t === p0.t) return p0.c;
    return p0.c + ((p1.c - p0.c) * (t - p0.t)) / (p1.t - p0.t);
  };

  const filledGaps: GapInterval[] = [];
  let filledMs = 0;
  for (const p of points) {
    if (p.holeFrom === null) continue;
    const s = Math.max(p.holeFrom, knownFrom);
    const e = Math.min(p.t, knownTo);
    if (e > s) {
      filledGaps.push({ startMs: s, endMs: e });
      filledMs += e - s;
    }
  }
  const unfilledGaps: GapInterval[] = [];
  if (knownFrom > a) unfilledGaps.push({ startMs: a, endMs: knownFrom });
  if (knownTo < b) unfilledGaps.push({ startMs: knownTo, endMs: b });
  const unfilledMs = unfilledGaps.reduce((t, g) => t + (g.endMs - g.startMs), 0);

  const cFrom = valueAt(knownFrom) as number;
  const cTo = valueAt(knownTo) as number;
  const inside = points.filter((p) => p.t >= knownFrom && p.t <= knownTo);
  return {
    delta: cTo - cFrom,
    coveredMs: knownTo - knownFrom - filledMs,
    filledMs,
    filledGaps,
    unfilledMs,
    unfilledGaps,
    contributors: inside.length,
    resets: resetTimes.filter((t) => t > knownFrom && t <= knownTo).length,
    hasDecrease: hasDecrease && points.some((p, i) => i > 0 && p.v < points[i - 1]!.v && p.t > knownFrom && p.t <= knownTo),
    knownFrom,
    knownTo,
    valueAt,
  };
}

/** The increase in each time-of-use tier: C(end) - C(start) over each span, inside the known window. */
export function counterTierEnergy(core: CounterCore, spans: readonly TierSpan[]): TierEnergy[] {
  const acc = new Map<string, { kwh: number; ms: number }>();
  for (const sp of spans) {
    const s = Math.max(sp.startMs, core.knownFrom);
    const e = Math.min(sp.endMs, core.knownTo);
    if (!(e > s)) continue;
    const c0 = core.valueAt(s);
    const c1 = core.valueAt(e);
    if (c0 === null || c1 === null) continue;
    const cur = acc.get(sp.tier) ?? { kwh: 0, ms: 0 };
    acc.set(sp.tier, { kwh: cur.kwh + (c1 - c0), ms: cur.ms + (e - s) });
  }
  return [...acc.entries()].map(([tier, v]) => ({ tier, kwh: v.kwh, seconds: v.ms / 1000 }));
}

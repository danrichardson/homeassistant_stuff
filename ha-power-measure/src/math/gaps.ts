// Gap handling. A short hole in the readings (a sensor blip, one missing
// statistics bin) is bridged by linear interpolation between the reading just
// before and the reading just after it. Holes at the very start or end of the
// range have only one neighbour, so they are NOT filled: that time stays unknown.
//
// This is a rough-estimate tool, not science: the result carries how much was
// filled, and a simple reliable / not-reliable flag (see coverage.ts).

import type { GapInterval } from "../data/types";

/** A stretch of time with a known power level. Ascending, non-overlapping. */
export interface Segment {
  startMs: number;
  endMs: number;
  value: number;
}

/** A bridged gap: power ramps in a straight line from `w0` at the start to `w1` at the end. */
export interface Ramp {
  startMs: number;
  endMs: number;
  w0: number;
  w1: number;
}

export interface GapFill {
  /** Interpolated internal gaps. */
  filledMs: number;
  filledValueMs: number;
  filledGaps: GapInterval[];
  /** The same gaps with their end levels, so energy can be split by time of day. */
  filledRamps: Ramp[];
  /** Time with no neighbour on one side (range start / end) or no data at all. */
  unfilledMs: number;
  unfilledGaps: GapInterval[];
}

export function fillGaps(startMs: number, endMs: number, segments: readonly Segment[]): GapFill {
  const out: GapFill = { filledMs: 0, filledValueMs: 0, filledGaps: [], filledRamps: [], unfilledMs: 0, unfilledGaps: [] };
  if (segments.length === 0) {
    out.unfilledMs = endMs - startMs;
    out.unfilledGaps.push({ startMs, endMs });
    return out;
  }
  let cursor = startMs;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (seg.startMs > cursor) {
      const gap = { startMs: cursor, endMs: seg.startMs };
      const ms = gap.endMs - gap.startMs;
      const left = i > 0 ? segments[i - 1]! : null;
      if (left) {
        // straight line from the last known level to the next: its mean is the average of the two
        out.filledMs += ms;
        out.filledValueMs += ((left.value + seg.value) / 2) * ms;
        out.filledGaps.push(gap);
        out.filledRamps.push({ startMs: gap.startMs, endMs: gap.endMs, w0: left.value, w1: seg.value });
      } else {
        out.unfilledMs += ms;
        out.unfilledGaps.push(gap);
      }
    }
    cursor = seg.endMs;
  }
  if (cursor < endMs) {
    out.unfilledMs += endMs - cursor;
    out.unfilledGaps.push({ startMs: cursor, endMs });
  }
  return out;
}

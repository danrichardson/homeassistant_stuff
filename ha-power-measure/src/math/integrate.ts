// Pure piecewise integration. No DOM, no Lit, no `hass`, no network: just
// numbers in, numbers out. Never base this on chart pixels or display points.

import type { GapInterval, ValueState, TimeRange } from "../data/types";
import { fillGaps, type Ramp, type Segment } from "./gaps";

/** Raw integration outcome, before coverage / quality policy is applied. */
export interface IntegrationCore {
  /** Sum of value * milliseconds over COVERED time. Signed. */
  valueMs: number;
  coveredMs: number;
  /** States / bins that contributed with positive overlap. */
  contributors: number;
  /** Smallest covered reading in value (Infinity when nothing is covered). */
  minValue: number;
  /** Largest covered reading (-Infinity when nothing is covered). */
  maxValue: number;
  /** Every uncovered stretch (filled or not). */
  gaps: GapInterval[];
  /** Internal gaps bridged by interpolation (see gaps.ts). Not included in valueMs / coveredMs. */
  filledMs: number;
  filledValueMs: number;
  filledGaps: GapInterval[];
  /** What the energy is made of, kept so it can be split by time of day (see tou.ts). */
  segments: Segment[];
  filledRamps: Ramp[];
  /** Uncovered time that could not be bridged (no neighbour on one side). */
  unfilledMs: number;
  unfilledGaps: GapInterval[];
  /** A statistics bin was only partly inside the range (always false for raw). */
  partialBins: boolean;
}

export function emptyCore(): IntegrationCore {
  return {
    valueMs: 0,
    coveredMs: 0,
    contributors: 0,
    minValue: Infinity,
    maxValue: -Infinity,
    gaps: [],
    filledMs: 0,
    filledValueMs: 0,
    filledGaps: [],
    segments: [],
    filledRamps: [],
    unfilledMs: 0,
    unfilledGaps: [],
    partialBins: false,
  };
}

/** Attach the interpolation result to a core that has collected its covered segments. */
export function applyGapFill(core: IntegrationCore, a: number, b: number, segments: readonly Segment[]): void {
  const fill = fillGaps(a, b, segments);
  core.filledMs = fill.filledMs;
  core.filledValueMs = fill.filledValueMs;
  core.filledGaps = fill.filledGaps;
  core.segments = [...segments];
  core.filledRamps = fill.filledRamps;
  core.unfilledMs = fill.unfilledMs;
  core.unfilledGaps = fill.unfilledGaps;
  core.gaps = [...fill.filledGaps, ...fill.unfilledGaps].sort((x, y) => x.startMs - y.startMs);
}

export function assertValidRange(range: TimeRange): void {
  const { startMs, endMs } = range;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !(startMs < endMs)) {
    throw new RangeError(`Invalid time range: ${startMs} .. ${endMs}`);
  }
}

/**
 * Sort ascending by time and collapse duplicate timestamps. Deterministic rule:
 * for the same timestamp the LAST entry in the input wins (a later write
 * supersedes an earlier one). Non-finite timestamps are dropped.
 */
export function sortAndDedupe(states: readonly ValueState[]): ValueState[] {
  const indexed = states
    .map((state, order) => ({ state, order }))
    .filter(({ state }) => Number.isFinite(state.timeMs));
  indexed.sort((a, b) => a.state.timeMs - b.state.timeMs || a.order - b.order);
  const out: ValueState[] = [];
  for (const { state } of indexed) {
    const last = out[out.length - 1];
    if (last && last.timeMs === state.timeMs) {
      out[out.length - 1] = state;
    } else {
      out.push(state);
    }
  }
  return out;
}

/**
 * Integrate raw state history over the half-open range [A, B).
 *
 * Convention (sample-and-hold, left-continuous): a state is valid from its own
 * timestamp until the NEXT state (of any kind), clipped to the range. The last
 * state holds until B. Consequences:
 *  - the state in force at A (the anchor, at or before A) applies from A;
 *  - a null state (unknown / unavailable / non-numeric) ends coverage at its
 *    timestamp and contributes nothing: missing coverage, never zero;
 *  - nothing is invented before the earliest known state;
 *  - adjacent ranges [A,B) and [B,C) never double count B.
 */
export function integrateStates(
  states: readonly ValueState[],
  range: TimeRange,
): IntegrationCore {
  assertValidRange(range);
  const { startMs: a, endMs: b } = range;
  const sorted = sortAndDedupe(states);

  const core = emptyCore();
  const segments: Segment[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const state = sorted[i]!;
    const next = sorted[i + 1];
    if (state.value === null || !Number.isFinite(state.value)) continue;

    const segStart = Math.max(state.timeMs, a);
    const segEnd = Math.min(next ? next.timeMs : b, b);
    const ms = segEnd - segStart;
    if (!(ms > 0)) continue;

    segments.push({ startMs: segStart, endMs: segEnd, value: state.value });
    core.valueMs += state.value * ms;
    core.coveredMs += ms;
    core.contributors += 1;
    if (state.value < core.minValue) core.minValue = state.value;
    if (state.value > core.maxValue) core.maxValue = state.value;
  }
  applyGapFill(core, a, b, segments);
  return core;
}

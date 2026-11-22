// Canonical data model. Everything inside the app uses epoch MILLISECONDS (UTC)
// and each series' CANONICAL unit (watts for any power sensor, the sensor's own unit
// otherwise; see math/units.ts). Conversion from Home Assistant wire formats happens
// only in src/data/ha-history.ts and src/data/normalize.ts.

import type { TierEnergy } from "../math/tou";
import type { UnitInfo } from "../math/units";

export type DataSource = "raw" | "statistics_5minute" | "statistics_hour";

/**
 * - complete:    raw states cover the whole range
 * - estimated:   statistics (5-minute / hourly means) cover the whole range
 * - partial:     some of the range has no usable data (energy is over covered time only)
 * - unavailable: no usable data at all (this is NOT "0 kWh")
 */
export type DataQuality = "complete" | "estimated" | "partial" | "unavailable";

export interface TimeRange {
  startMs: number; // inclusive
  endMs: number; // exclusive; startMs < endMs
}

/** A state interpreted as a value (in the series' canonical unit) valid from timeMs until the next state. */
export interface ValueState {
  timeMs: number;
  value: number | null; // null = unknown / unavailable / not numeric
}

/** A recorder statistics bin: time-weighted mean value over [startMs, endMs), with its min / max when known. */
export interface MeanBin {
  startMs: number;
  endMs: number;
  meanValue: number | null;
  /** The bin's own minimum / maximum, when Home Assistant gave them (used for levels). */
  minValue?: number | null;
  maxValue?: number | null;
  source: "statistics_5minute" | "statistics_hour";
}

/** One uncovered stretch inside the selected range. */
export interface GapInterval {
  startMs: number;
  endMs: number;
}

export interface QuantityResult {
  range: TimeRange;
  /** How this series was measured, and in which units (kind, canonical unit, quantity unit ...). */
  info: UnitInfo;
  /**
   * rate: the integral over the covered time (energy in kWh, volume in L ...). counter: the increase.
   * level: always null (a level has no total). null also when nothing is covered.
   */
  signedQty: number | null;
  /** Same as signedQty, but only when no reading went the wrong way (load semantics). */
  consumptionQty: number | null;
  /**
   * Time-weighted mean over COVERED time (not the full range). For a level or a rate that is the mean
   * value; for a counter the mean rate of increase (watts for energy, quantity per hour otherwise).
   */
  averageValue: number | null;
  /** Extremes and the first / last reading of the covered time, in the canonical unit (levels and rates). */
  minValue: number | null;
  maxValue: number | null;
  firstValue: number | null;
  lastValue: number | null;
  durationSeconds: number;
  coveredSeconds: number;
  coverageRatio: number;
  source: DataSource | null;
  quality: DataQuality;
  warnings: string[];
  /** Number of states / bins that contributed. */
  calculatedFrom: number;
  /** Internal gaps bridged by interpolation, and how much time that was. */
  filledSeconds: number;
  filledGaps: GapInterval[];
  /** Time that could not be bridged (the range start or end has no reading). */
  unfilledSeconds: number;
  /**
   * Simple pass/fail: true when every hole was bridgeable and the bridged part is a
   * small share of the range. false means "rough estimate, take with salt".
   */
  reliable: boolean;
  /** True when at least one statistics bin was only partly inside the range. */
  partialBins: boolean;
  /** Every uncovered stretch, filled or not (debug drawer). */
  gaps: GapInterval[];
  /**
   * Set only on a result that adds up SEVERAL selected ranges of ONE series: the per-range results
   * (in time order). `range` is then the hull of all of them and `durationSeconds` the SUM of
   * their lengths. Never used to add different series together.
   */
  parts?: QuantityResult[];
  /**
   * Energy split by time-of-use tier, present only when a `tou` schedule is configured. Over the time the
   * figure represents (known plus bridged), so the tiers add up to `signedQty`.
   */
  tiers?: TierEnergy[];
}

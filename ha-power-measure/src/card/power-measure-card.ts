// The Home Assistant custom card: icon toolbar + chart + (only when something is
// selected) a result panel. Thin by design: data access, math and chart live
// elsewhere. Several series can share the chart; each is measured SEPARATELY and
// the results are never summed.

import { html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import "../chart/history-chart";
import type { RangesChangedDetail, ViewChangedDetail, ZoomSelectedDetail } from "../chart/history-chart";
import type { ChartPoint, ChartSeries } from "../chart/scales";
import {
  clampRange,
  ensureMinSpan,
  mergeRanges,
  normalizeSelection,
  popView,
  pushView,
  revealRange,
  sameRange,
  type Mode,
} from "../chart/selection-model";
import { sourceLabel } from "../data/coverage";
import {
  describeFetchError,
  fetchRawHistory,
  fetchRawHistoryMany,
  fetchStatisticsBins,
  fetchStatisticsMany,
  type HassLike,
} from "../data/ha-history";
import { createLatestGuard, measureRanges, type MeasureOutcome } from "../data/measure";
import { binsToPoints, hasData, heldBucketPoints } from "../data/series";
import type { QuantityResult, MeanBin, ValueState, TimeRange } from "../data/types";
import { estimateCost } from "../math/cost";
import { splitByTier, touCost } from "../math/tou";
import { classifySeries, parseValue, resetsOnDecrease, type UnitInfo } from "../math/units";
import {
  averageLabel,
  formatAverage,
  formatCost,
  formatDuration,
  formatKwh,
  formatQty,
  formatQtyBrief,
  formatRangeLabel,
  formatRangeShort,
  formatRate,
  formatStateValue,
  formatValue,
  localInputToUtcMs,
  utcMsToLocalInput,
  zoneOffsetMs,
} from "../ui/format";
import { VERSION } from "../version";
import { parseConfig, type ResolvedConfig, type ResolvedSeries } from "./config";
import { iconClock, iconInfo, iconMeasure, iconPlus, iconZoomIn, iconZoomOut } from "./icons";
import { cardStyles } from "./styles";

/** Up to this many hours the raw history is fetched once and reused for every selection. */
const RAW_WINDOW_MAX_HOURS = 48;

const DISCLAIMER = "Estimated from sampled power, not a utility meter reading.";

interface SeriesRuntime {
  spec: ResolvedSeries;
  name: string;
  info: UnitInfo | null; // how it is measured and in which units; null when it cannot be
  factor: number; // multiplier to the canonical unit
  resetOnDecrease: boolean; // counters: a decrease is a reset (HA total_increasing)
  axis: 0 | 1; // chart axis: left or right
  problem: string | null; // why this series cannot be measured, if so
}

interface SeriesResult {
  rt: SeriesRuntime;
  outcome: MeasureOutcome | null;
  error: string | null;
}

type LoadState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "error"; message: string };

type MeasureState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; results: SeriesResult[] };

/** A cost for one result: the amount, what it is based on, and the per-tier working for the (i). */
interface CostInfo {
  amount: number;
  label: string;
  lines: string[];
}

/** One series' figures for one result, as cells of a table row. */
type SeriesCells =
  | { ok: false; label: string }
  | { ok: true; isLevel: boolean; total: TemplateResult | null; average: string; cost: string; costLines: string[] };

/** One column group of the ranges table: "All" (Add up) or one range (Compare). `pick` takes that group's result of a series. */
interface ColumnGroup {
  pill: string;
  all: boolean;
  text: string;
  short: string;
  dur: string;
  lines: string[];
  pick: (res: SeriesResult) => QuantityResult | undefined;
}

/** The one shared tooltip behind every (i) icon. Positioned inside the result panel. */
interface TipState {
  owner: string;
  left: number;
  /** Exactly one of top / bottom is set: open downward from the icon, or upward over the chart. */
  top: number | null;
  bottom: number | null;
  maxWidth: number;
  lines: string[];
  caution: boolean;
  pinned: boolean;
}

export class PowerMeasureCard extends LitElement {
  static override properties = {
    _mode: { state: true },
    _view: { state: true },
    _selections: { state: true },
    _addArmed: { state: true },
    _chartSeries: { state: true },
    _load: { state: true },
    _measure: { state: true },
    _manualError: { state: true },
    _showTimes: { state: true },
    _combine: { state: true },
    _tip: { state: true },
  };

  declare _mode: Mode;
  declare _view: TimeRange | null;
  declare _selections: TimeRange[];
  declare _addArmed: boolean;
  declare _chartSeries: ChartSeries[];
  declare _load: LoadState;
  declare _measure: MeasureState;
  declare _manualError: string;
  declare _showTimes: boolean;
  /** Several ranges: "total" adds them up per series; "compare" shows each range side by side. */
  declare _combine: "total" | "compare";
  declare _tip: TipState | null;

  private _config: ResolvedConfig | null = null;
  private _hass: HassLike | null = null;
  private _window: TimeRange | null = null;
  private _rawByEntity: Map<string, ValueState[]> | null = null;
  private _loadedKey = "";
  /** Earlier zoom levels, newest last: zooming out steps back through them. */
  private _viewHistory: TimeRange[] = [];
  /** How long the last window load took, by step (shown in the debug drawer). */
  private _timing: Record<string, number> | null = null;
  private _timesTimer: number | undefined;
  private _resizeObserver: ResizeObserver | null = null;
  private _resizeRaf = 0;
  /** What `_fitTable` decided for the table on screen, and what it decided it for. */
  private _fitKey: unknown[] | null = null;
  private _fitFlags: readonly string[] = [];
  private _fitCap: number | null = null;
  private _timer: number | undefined;
  private readonly _loadGuard = createLatestGuard();
  private readonly _measureGuard = createLatestGuard();
  private readonly _rawCache = new Map<string, ValueState[]>();
  private readonly _binCache = new Map<string, MeanBin[]>();

  constructor() {
    super();
    this._mode = "measure";
    this._view = null;
    this._selections = [];
    this._addArmed = false;
    this._chartSeries = [];
    this._load = { kind: "idle" };
    this._measure = { kind: "idle" };
    this._manualError = "";
    this._showTimes = false;
    this._combine = "total";
    this._tip = null;
  }

  // --- Home Assistant card contract ---------------------------------------

  static getStubConfig(hass?: HassLike): Record<string, unknown> {
    const power = Object.entries(hass?.states ?? {}).find(
      ([id, s]) => id.startsWith("sensor.") && s?.attributes.device_class === "power",
    );
    return { entity: power?.[0] ?? "sensor.REPLACE_WITH_POWER_SENSOR", hours: 24 };
  }

  setConfig(config: unknown): void {
    const resolved = parseConfig(config); // throws on structural errors
    this._config = resolved;
    this._mode = resolved.defaultMode;
    this._loadedKey = "";
    this._resetData();
    this._syncTimer();
    this._maybeLoad();
  }

  getCardSize(): number {
    return 6;
  }

  /**
   * Sections-layout hint: span the full section width with automatic height.
   * (The chart is drawn by pixel width, so a wider card means finer selection.)
   */
  getGridOptions(): { columns: "full"; rows: "auto"; min_columns: number } {
    return { columns: "full", rows: "auto", min_columns: 6 };
  }

  set hass(hass: HassLike) {
    const previous = this._hass;
    this._hass = hass;
    const ids = this._config?.series.map((s) => s.entity) ?? [];
    // Re-render only when something this card shows has changed; unrelated
    // entity updates (which arrive constantly) must not cause work or queries.
    const changed =
      !previous ||
      ids.some((id) => previous.states[id] !== hass.states[id]) ||
      previous.locale !== hass.locale ||
      previous.config?.time_zone !== hass.config?.time_zone;
    if (changed) {
      this._maybeLoad();
      this.requestUpdate();
    }
  }

  get hass(): HassLike | null {
    return this._hass;
  }

  // --- lifecycle -----------------------------------------------------------

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    // Invalidate in-flight work so late replies cannot touch a closed card.
    this._loadGuard.next();
    this._measureGuard.next();
    this._loadedKey = "";
    this._clearTimer();
    window.clearTimeout(this._timesTimer);
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    cancelAnimationFrame(this._resizeRaf);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Whether a result table has room is decided from the card's own width.
    this._resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = requestAnimationFrame(() => this._fitTable());
    });
    this._resizeObserver.observe(this);
    this._syncTimer();
    this._maybeLoad();
  }

  protected override shouldUpdate(_changed: PropertyValues): boolean {
    return this._config !== null;
  }

  protected override updated(_changed: PropertyValues): void {
    this._fitTable();
  }

  /**
   * Fitting a result table to its card. Showing everything is the goal; when it does not fit, things are given up in
   * the order that loses least, and scrolling is the last resort. Each kind of giving up is a "move":
   *   fd  no lengths in range heads, "Avg power"        fn  series names cut to the room there is
   *   fr  range times short, "1:13-8:36 PM"             fs  snugger: smaller type, tighter cells
   *   fu  the unit moves from the figures into the head fp  series names become their dots
   *   ff  fewer digits                                   fq  range heads become numbered pills
   * (fn / fp and fr / fq are levels of one move each: whole, cut or short, dots or pills.) The markup has a variant for
   * every move and CSS shows the one in force (styles.ts), so trying a combination costs a layout, not a render.
   *
   * The search: all whole if it fits (the usual case on a wide card, one layout). Else, if even everything given up
   * does not fit, it scrolls, as little as possible. Else start from everything given up and take things back, the
   * most valuable first (names, then range heads, units, digits, type, ...), keeping each only if it still fits.
   * Names are the flexible part: they take back exactly the room that is left (at least a few letters).
   */
  private static readonly FIT_FLAGS = ["fd", "fn", "fr", "fs", "fu", "ff", "fp", "fq"];
  /** The least a cut name keeps: the dot and about six letters, or about four when the type is snug. Below that it is the dot alone. */
  private static readonly MIN_NAME_PX = 76;
  private static readonly MIN_NAME_SNUG_PX = 56;
  /**
   * What names keep when something else is being taken back (units, digits, type, whole range times): about eleven
   * letters. A name cut to four letters is worth more than a unit in every cell, when the head can carry the unit.
   */
  private static readonly COMFORT_NAME_PX = 110;
  /** [names, ranges, fd, fs, fu, ff]: names 0 whole / 1 cut / 2 dots; ranges 0 whole / 1 short / 2 pills; the rest on or off. */
  private static readonly FIT_WHOLE = [0, 0, 0, 0, 0, 0];
  private static readonly FIT_SMALLEST = [2, 2, 1, 1, 1, 1];
  /** What to take back, in order: [which, to level]. Dots to cut names and pills to short times first: what a reader misses most. */
  private static readonly FIT_TAKE_BACK: readonly (readonly [number, number])[] = [
    [0, 1], [1, 1], [4, 0], [5, 0], [3, 0], [0, 0], [1, 0], [2, 0],
  ];

  private static fitFlags(lv: readonly number[]): string[] {
    const [names, ranges, fd, fs, fu, ff] = lv;
    return [
      ...(fd ? ["fd"] : []),
      ...(names === 1 ? ["fn"] : names === 2 ? ["fp"] : []),
      ...(ranges === 1 ? ["fr"] : ranges === 2 ? ["fq"] : []),
      ...(fs ? ["fs"] : []),
      ...(fu ? ["fu"] : []),
      ...(ff ? ["ff"] : []),
    ];
  }

  private _fitTable(): void {
    const scroll = this.renderRoot.querySelector<HTMLElement>(".result .scroll");
    const table = scroll?.querySelector<HTMLTableElement>("table.ranges");
    const panel = scroll?.closest<HTMLElement>(".result");
    if (!scroll || !table || !panel) {
      this._fitKey = null;
      return;
    }
    const apply = (flags: readonly string[], cap: number | null): void => {
      table.classList.remove(...PowerMeasureCard.FIT_FLAGS);
      table.classList.add(...flags);
      table.dataset.fit = flags.join(" ");
      panel.classList.toggle("tight", flags.includes("fs"));
      if (cap === null) table.style.removeProperty("--name-cap");
      else table.style.setProperty("--name-cap", `${cap}px`);
    };

    // The same table at the same width: nothing to decide again (a tooltip opening re-renders the card).
    const key = [table, this.clientWidth, this._combine, this._measure, this._selections];
    if (this._fitKey && key.every((k, i) => k === this._fitKey![i])) {
      apply(this._fitFlags, this._fitCap);
      return;
    }

    const over = (): number => table.offsetWidth - scroll.clientWidth;
    /** Does this combination fit? With cut names, how much may the names keep (null: none cut)? */
    const test = (lv: readonly number[], atLeast = 0): { fits: boolean; cap: number | null } => {
      const flags = PowerMeasureCard.fitFlags(lv);
      apply(flags, null);
      const missing = over();
      if (missing <= 1) return { fits: true, cap: null };
      if (lv[0] === 1) {
        // Names give exactly as much as is missing, so they keep all the room there is.
        const widest = Math.max(0, ...[...table.querySelectorAll<HTMLElement>("td.name .namebox")].map((n) => n.getBoundingClientRect().width));
        const trial = Math.floor(widest - missing);
        const least = Math.max(atLeast, lv[3] === 1 ? PowerMeasureCard.MIN_NAME_SNUG_PX : PowerMeasureCard.MIN_NAME_PX);
        if (trial >= least) {
          apply(flags, trial);
          if (over() <= 1) return { fits: true, cap: trial };
        }
      }
      return { fits: false, cap: null };
    };

    let current: number[] = [...PowerMeasureCard.FIT_WHOLE];
    let cap: number | null = null;
    if (!test(current).fits) {
      current = [...PowerMeasureCard.FIT_SMALLEST];
      const smallest = test(current);
      if (smallest.fits) {
        cap = smallest.cap;
        for (const [i, [which, level]] of PowerMeasureCard.FIT_TAKE_BACK.entries()) {
          if (current[which]! <= level) continue;
          const next = [...current];
          next[which] = level;
          // The first two give names and range heads back their letters; the rest must not take them away again.
          const t = test(next, i < 2 ? 0 : PowerMeasureCard.COMFORT_NAME_PX);
          if (t.fits) {
            current = next;
            cap = t.cap;
          }
        }
      }
      // (If even the smallest does not fit, it scrolls: as little as possible, with everything given up.)
    }
    const flags = PowerMeasureCard.fitFlags(current);
    apply(flags, cap);
    this._fitKey = key;
    this._fitFlags = flags;
    this._fitCap = cap;
  }

  // --- auto refresh --------------------------------------------------------

  private _clearTimer(): void {
    if (this._timer !== undefined) window.clearInterval(this._timer);
    this._timer = undefined;
  }

  private _syncTimer(): void {
    this._clearTimer();
    const minutes = this._config?.refreshMinutes ?? 0;
    if (minutes > 0 && this.isConnected) {
      this._timer = window.setInterval(() => this._autoRefresh(), minutes * 60_000);
    }
  }

  /** Slide the window forward, but never under someone who is looking at a selection or a zoom. */
  private _autoRefresh(): void {
    if (document.hidden) return;
    if (this._load.kind === "error") {
      this._loadedKey = ""; // a failed first load is retried on the timer
      this._maybeLoad();
      return;
    }
    if (this._selections.length > 0 || this._isZoomed()) return;
    if (this._load.kind !== "ready" || this._measure.kind === "loading") return;
    void this._loadWindow(true);
  }

  // --- data ----------------------------------------------------------------

  private get _tz(): string | undefined {
    const h = this._hass;
    return h?.locale?.time_zone === "server" ? h.config?.time_zone : undefined;
  }

  /** Time-of-use windows are wall-clock times at the utility, i.e. Home Assistant's own time zone. */
  private get _touZone(): string | undefined {
    return this._hass?.config?.time_zone;
  }

  private get _lang(): string | undefined {
    return this._hass?.locale?.language;
  }

  /**
   * Every configured series with its display name, how it is measured (rate, level or counter, from the
   * config, the entity's state_class and its unit), the chart axis it uses, and any reason it cannot be used.
   * At most two different units fit on one chart (a left and a right axis).
   */
  private _runtime(): SeriesRuntime[] {
    const cfg = this._config;
    const hass = this._hass;
    if (!cfg || !hass) return [];
    const axisUnits: string[] = [];
    return cfg.series.map((spec): SeriesRuntime => {
      const st = hass.states[spec.entity];
      const friendly = st?.attributes.friendly_name;
      const name = spec.name ?? (typeof friendly === "string" ? friendly : spec.entity);
      const bad = (problem: string): SeriesRuntime => ({ spec, name, info: null, factor: 1, resetOnDecrease: false, axis: 0, problem });
      if (!st) return bad(`Entity not found: ${spec.entity}`);
      if (parseValue(st.state, 1) === null && st.state !== "unknown" && st.state !== "unavailable") {
        return bad(`${spec.entity} is not a numeric sensor (its state is "${st.state}").`);
      }
      const unit = st.attributes.unit_of_measurement;
      const stateClass = st.attributes.state_class;
      const unitText = typeof unit === "string" ? unit : null;
      const info = classifySeries({
        unit: unitText,
        stateClass: typeof stateClass === "string" ? stateClass : null,
        kind: spec.kind,
      });
      if (!info) {
        return bad(
          `Cannot measure "${unitText ?? "no unit"}" as a rate (a quantity per time such as W or L/min). ` +
            "Set kind: level to get its average, minimum and maximum, or kind: counter for a running total.",
        );
      }
      let axis = axisUnits.indexOf(info.unit);
      if (axis < 0) {
        if (axisUnits.length >= 2) {
          return bad(`Only two different units fit on one chart (${axisUnits.join(" and ")} are already used). Put ${info.unit || "this series"} in its own card.`);
        }
        axisUnits.push(info.unit);
        axis = axisUnits.length - 1;
      }
      return {
        spec,
        name,
        info,
        factor: info.factor,
        resetOnDecrease: resetsOnDecrease(typeof stateClass === "string" ? stateClass : null, st.attributes.last_reset != null),
        axis: axis === 0 ? 0 : 1,
        problem: null,
      };
    });
  }

  private _resetData(): void {
    this._loadGuard.next();
    this._measureGuard.next();
    this._rawByEntity = null;
    this._window = null;
    this._view = null;
    this._viewHistory = [];
    this._selections = [];
    this._addArmed = false;
    this._chartSeries = [];
    this._load = { kind: "idle" };
    this._measure = { kind: "idle" };
    this._tip = null;
    this._rawCache.clear();
    this._binCache.clear();
  }

  private _maybeLoad(): void {
    const cfg = this._config;
    if (!cfg || !this._hass || !this.isConnected) return;
    const valid = this._runtime().filter((r) => r.problem === null);
    if (valid.length === 0) return;
    const key = `${valid.map((r) => r.spec.entity).join(",")}|${cfg.hours}`;
    if (key === this._loadedKey) return;
    this._loadedKey = key;
    void this._loadWindow(false);
  }

  /** `silent`: an automatic refresh. Keep what is on screen until the new data arrives. */
  private async _loadWindow(silent: boolean): Promise<void> {
    const cfg = this._config;
    const hass = this._hass;
    if (!cfg || !hass) return;
    const valid = this._runtime().filter((r) => r.problem === null);
    if (valid.length === 0) return;
    const token = this._loadGuard.next();
    if (!silent) {
      this._measureGuard.next();
      this._rawCache.clear();
      this._binCache.clear();
      this._selections = [];
      this._addArmed = false;
      this._measure = { kind: "idle" };
      this._tip = null;
      this._load = { kind: "loading" };
    }

    const clock = (): number => performance.now();
    const t0 = clock();
    const timing: Record<string, number> = {};
    const end = Date.now();
    const window: TimeRange = { startMs: end - cfg.hours * 3_600_000, endMs: end };
    const ids = valid.map((r) => r.spec.entity);
    const factors = Object.fromEntries(valid.map((r) => [r.spec.entity, r.factor]));
    const raw = new Map<string, ValueState[]>();
    const pointsBy: Record<string, ChartPoint[]> = {};
    let lastError: unknown = null;
    let anyOk = false;

    if (cfg.hours <= RAW_WINDOW_MAX_HOURS) {
      try {
        const byEntity = await fetchRawHistoryMany(hass, ids, window, factors);
        timing.rawRequestMs = Math.round(clock() - t0);
        if (!this._loadGuard.isCurrent(token)) return;
        anyOk = true;
        for (const id of ids) {
          const states = byEntity[id] ?? [];
          raw.set(id, states);
          // Drawn as the HELD value (time-weighted per bucket), so a sensor that only
          // reports on change stays flat between reports instead of sloping.
          pointsBy[id] = heldBucketPoints(states, window, cfg.displayAverageMinutes * 60_000);
        }
      } catch (err) {
        lastError = err;
      }
    }
    // Series with nothing drawable (raw history gone, or not fetched) fall back to statistics.
    for (const period of ["5minute", "hour"] as const) {
      const missing = ids.filter((id) => !hasData(pointsBy[id] ?? []));
      if (missing.length === 0) break;
      try {
        const tStats = clock();
        const byEntity = await fetchStatisticsMany(hass, missing, window, period, factors);
        timing[`statistics_${period}_Ms`] = Math.round(clock() - tStats);
        if (!this._loadGuard.isCurrent(token)) return;
        anyOk = true;
        for (const id of missing) {
          const candidate = binsToPoints(byEntity[id] ?? []);
          if (hasData(candidate)) pointsBy[id] = candidate;
        }
      } catch (err) {
        lastError = err;
      }
    }
    if (!this._loadGuard.isCurrent(token)) return;
    if (!anyOk) {
      if (!silent) {
        this._loadedKey = ""; // allow a retry on the next hass update / timer
        this._load = { kind: "error", message: describeFetchError(lastError) };
      }
      return; // a failed silent refresh keeps the previous data
    }

    this._rawByEntity = raw.size > 0 ? raw : null;
    this._window = window;
    this._view = window;
    this._viewHistory = [];
    this._chartSeries = valid.map((rt) => ({
      id: rt.spec.entity,
      name: rt.name,
      color: rt.spec.color,
      points: pointsBy[rt.spec.entity] ?? [],
      unit: rt.info!.unit,
      axis: rt.axis,
      anchorZero: rt.info!.kind === "rate",
    }));
    timing.totalMs = Math.round(clock() - t0);
    timing.processingMs = timing.totalMs - (timing.rawRequestMs ?? 0) - Object.entries(timing).reduce((t, [k, v]) => (k.startsWith("statistics_") ? t + v : t), 0);
    this._timing = timing;
    this._load = { kind: "ready" };
  }

  private async _getRaw(rt: SeriesRuntime, range: TimeRange): Promise<ValueState[]> {
    const id = rt.spec.entity;
    const win = this._window;
    const cached = this._rawByEntity?.get(id);
    // Whole-window cache: any selection inside the loaded window needs no query.
    if (cached && win && range.startMs >= win.startMs && range.endMs <= win.endMs) return cached;
    const key = `${id}|${range.startMs}|${range.endMs}`;
    const hit = this._rawCache.get(key);
    if (hit) return hit;
    const states = await fetchRawHistory(this._hass!, id, range, rt.factor);
    this._rawCache.set(key, states);
    return states;
  }

  private async _getBins(rt: SeriesRuntime, range: TimeRange, period: "5minute" | "hour"): Promise<MeanBin[]> {
    const id = rt.spec.entity;
    const key = `${id}|${period}|${range.startMs}|${range.endMs}`;
    const hit = this._binCache.get(key);
    if (hit) return hit;
    const bins = await fetchStatisticsBins(this._hass!, id, range, period, rt.factor);
    this._binCache.set(key, bins);
    return bins;
  }

  /** Measure every selected range of every series. Ranges are added up WITHIN a series, never across series. */
  private async _runMeasure(ranges: TimeRange[]): Promise<void> {
    const token = this._measureGuard.next();
    this._selections = ranges;
    this._measure = { kind: "loading" };
    this._manualError = "";
    this._tip = null;
    const valid = this._runtime().filter((r) => r.problem === null);
    const results = await Promise.all(
      valid.map(async (rt): Promise<SeriesResult> => {
        try {
          const tou = this._config?.tou ?? null;
          const outcome = await measureRanges(ranges, {
            info: rt.info!,
            resetOnDecrease: rt.resetOnDecrease,
            getRaw: (r) => this._getRaw(rt, r),
            getBins: (r, p) => this._getBins(rt, r, p),
            ...(tou ? { tierSpans: (r: TimeRange) => splitByTier(r, tou, (ms) => zoneOffsetMs(ms, this._touZone)) } : {}),
          });
          return { rt, outcome, error: null };
        } catch (err) {
          return { rt, outcome: null, error: describeFetchError(err) };
        }
      }),
    );
    if (!this._measureGuard.isCurrent(token)) return; // superseded by a newer selection
    this._measure = { kind: "ready", results };
  }

  // --- interaction ---------------------------------------------------------

  /** The chart reports the full list of measured ranges after any measure drag, edit or removal. */
  private _onRangesChanged(e: CustomEvent<RangesChangedDetail>): void {
    this._addArmed = false; // the "+" arms exactly one drag
    const ranges = e.detail.ranges;
    if (ranges.length === 0) this._clear();
    else void this._runMeasure(ranges);
  }

  private _onZoomSelected(e: CustomEvent<ZoomSelectedDetail>): void {
    const win = this._window;
    if (!win) return;
    if (this._view) this._viewHistory = pushView(this._viewHistory, this._view, win);
    this._view = ensureMinSpan(e.detail.range, win);
  }

  /** Pan or wheel zoom: the view moves, but the zoom history is left as it is. */
  private _onViewChanged(e: CustomEvent<ViewChangedDetail>): void {
    this._view = e.detail.view;
    if (sameRange(this._view, this._window)) this._viewHistory = [];
  }

  /** One step back out: the zoom level before the last zoom, or everything when there is none. */
  private _zoomBack(): void {
    const win = this._window;
    if (!win || !this._view) return;
    const back = popView(this._viewHistory, this._view, win);
    this._viewHistory = back.history;
    this._view = back.view;
  }

  private _isZoomed(): boolean {
    const v = this._view;
    const w = this._window;
    return v !== null && w !== null && (v.startMs !== w.startMs || v.endMs !== w.endMs);
  }

  /** Everything at once (double-click), forgetting the zoom history. */
  private _resetZoom(): void {
    this._viewHistory = [];
    this._view = this._window;
  }

  private _clear(): void {
    this._measureGuard.next(); // discard any in-flight calculation
    this._selections = [];
    this._addArmed = false;
    this._measure = { kind: "idle" };
    this._manualError = "";
    this._tip = null;
  }

  private _onKeyDown(e: KeyboardEvent): void {
    if (e.key !== "Escape") return;
    if (this._tip) {
      e.stopPropagation();
      this._tip = null;
    } else if (this._addArmed) {
      e.stopPropagation();
      this._addArmed = false;
    } else if (this._selections.length > 0 || this._measure.kind !== "idle") {
      e.stopPropagation();
      this._clear();
    } else if (this._showTimes) {
      e.stopPropagation();
      this._showTimes = false;
    }
  }

  // --- typed times: the same ranges as the bands, edited in step with them ---

  /** A time as the datetime-local field holds it (the shortest form, so it compares equal to the field's own value). */
  private _inputValue(ms: number): string {
    return utcMsToLocalInput(ms, this._tz).replace(/:00$/, "");
  }

  /** A field changed. Wait for typing to settle (each digit is a valid time by itself), then apply. */
  private _onTimesChange(e: Event, index: number): void {
    const row = e.currentTarget as HTMLElement;
    window.clearTimeout(this._timesTimer);
    this._timesTimer = window.setTimeout(() => this._commitTimes(row, index), 450);
  }

  /** Leaving a field applies at once. */
  private _onTimesBlur(e: FocusEvent, index: number): void {
    const row = e.currentTarget as HTMLElement;
    if (this._timesTimer === undefined) return;
    window.clearTimeout(this._timesTimer);
    this._timesTimer = undefined;
    this._commitTimes(row, index);
  }

  private _commitTimes(row: HTMLElement, index: number): void {
    this._timesTimer = undefined;
    const startEl = row.querySelector<HTMLInputElement>('input[name="start"]');
    const endEl = row.querySelector<HTMLInputElement>('input[name="end"]');
    if (!startEl || !endEl || !this.isConnected || !row.isConnected) return;
    const current = index >= 0 ? this._selections[index] : undefined;
    if (index >= 0 && !current) return; // that range is gone (removed or merged) since the field changed
    // A field the user did not touch keeps its exact milliseconds (the field only shows seconds).
    const read = (el: HTMLInputElement, existing: number | undefined): number | null => {
      if (el.value === "") return null;
      if (existing !== undefined && el.value === this._inputValue(existing)) return existing;
      return localInputToUtcMs(el.value, this._tz);
    };
    const a = read(startEl, current?.startMs);
    const b = read(endEl, current?.endMs);
    if (a === null || b === null) return; // still being typed
    const win = this._window;
    if (a === b) {
      this._manualError = "Start and end must be different times.";
      return;
    }
    if (a > b) {
      this._manualError = "The end must be after the start.";
      return;
    }
    const range = win ? clampRange({ startMs: a, endMs: b }, win) : { startMs: a, endMs: b };
    if (!range) {
      this._manualError = win ? `Outside the chart (${formatRangeLabel(win.startMs, win.endMs, this._tz, this._lang)}).` : "Outside the chart.";
      return;
    }
    // Times past the loaded history are pulled back to it, and the fields show what was actually used.
    startEl.value = this._inputValue(range.startMs);
    endEl.value = this._inputValue(range.endMs);
    this._manualError = "";
    const next = index >= 0 && current ? this._selections.map((r, i) => (i === index ? range : r)) : [...this._selections, range];
    // The chart follows the times: slide or widen the view until the whole range is on screen.
    if (win && this._view) this._view = revealRange(this._view, range, win);
    void this._runMeasure(mergeRanges(next));
  }

  // --- (i) tooltips --------------------------------------------------------

  private _openTip(e: Event, owner: string, lines: string[], caution: boolean, pinned: boolean, above: boolean): void {
    const button = e.currentTarget as HTMLElement;
    const panel = this.renderRoot.querySelector(".result") as HTMLElement | null;
    if (!panel) return;
    const b = button.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    const maxWidth = Math.max(160, Math.min(320, p.width - 16));
    const left = Math.max(8, Math.min(b.left - p.left - 8, p.width - maxWidth - 8));
    this._tip = {
      owner,
      left,
      top: above ? null : b.bottom - p.top + 6,
      bottom: above ? p.bottom - b.top + 6 : null,
      maxWidth,
      lines,
      caution,
      pinned,
    };
  }

  /**
   * An (i) icon. Hover or focus shows the text; a click pins it (for touch).
   * `above`: open over the chart instead of over the numbers underneath.
   */
  private _info(owner: string, lines: string[], caution: boolean, above = false): TemplateResult {
    return this._hint(owner, lines, caution, iconInfo, "info", above);
  }

  /**
   * A small button whose hover / focus / tap shows `lines` in the shared tooltip: the (i), and in tight spaces
   * the dot that stands for a series or the pill that stands for a range.
   */
  private _hint(owner: string, lines: string[], caution: boolean, content: TemplateResult, cls: string, above = false, label?: string, guard?: (el: HTMLElement) => boolean): TemplateResult {
    return html`<button
      type="button"
      class="${cls} ${caution ? "caution" : ""}"
      aria-label=${label ?? lines.join(" ")}
      @pointerenter=${(e: PointerEvent) => {
        if (guard && !guard(e.currentTarget as HTMLElement)) return;
        if (e.pointerType === "mouse" && !this._tip?.pinned) this._openTip(e, owner, lines, caution, false, above);
      }}
      @pointerleave=${() => {
        if (this._tip && !this._tip.pinned) this._tip = null;
      }}
      @focus=${(e: FocusEvent) => {
        if (guard && !guard(e.currentTarget as HTMLElement)) return;
        if (!this._tip) this._openTip(e, owner, lines, caution, false, above);
      }}
      @blur=${() => {
        if (this._tip && !this._tip.pinned) this._tip = null;
      }}
      @click=${(e: Event) => {
        if (guard && !guard(e.currentTarget as HTMLElement)) return;
        if (this._tip?.pinned && this._tip.owner === owner) this._tip = null;
        else this._openTip(e, owner, lines, caution, true, above);
      }}
    >${content}</button>`;
  }

  private _renderTip(): TemplateResult | typeof nothing {
    const t = this._tip;
    if (!t) return nothing;
    return html`<div
      class="tip ${t.caution ? "caution" : ""}"
      role="tooltip"
      style=${styleMap({
        left: `${t.left}px`,
        ...(t.top !== null ? { top: `${t.top}px` } : { bottom: `${t.bottom}px` }),
        maxWidth: `${t.maxWidth}px`,
      })}
    >${t.lines.map((l) => html`<div>${l}</div>`)}</div>`;
  }

  // --- rendering -----------------------------------------------------------

  protected override render(): TemplateResult {
    const cfg = this._config!;
    const hass = this._hass;
    const runtime = this._runtime();
    const single = runtime.length === 1 ? runtime[0]! : null;
    const st = single ? hass?.states[single.spec.entity] : undefined;
    const title = cfg.title ?? (single ? single.name : "History");
    let now = "";
    if (single && st) {
      const precision = hass?.entities?.[single.spec.entity]?.display_precision;
      const unit = st.attributes.unit_of_measurement;
      const unitText = typeof unit === "string" ? unit : "";
      const numeric = parseValue(st.state, 1) !== null;
      now = numeric
        ? `${formatStateValue(st.state, typeof precision === "number" ? precision : undefined, this._lang)} ${unitText}`.trim()
        : st.state;
    }
    const problems = runtime.filter((r) => r.problem !== null);
    const allBad = problems.length === runtime.length;
    const zoomedIn = this._isZoomed();

    return html`
      <ha-card @keydown=${(e: KeyboardEvent) => this._onKeyDown(e)}>
        <div class="head">
          <div>
            <div class="title">${title}</div>
            ${now ? html`<div class="now">${now}</div>` : nothing}
          </div>
          <div class="toolbar">
            ${zoomedIn
              ? html`<button
                  type="button"
                  class="icon plain"
                  aria-label="Zoom out"
                  title="Back to the previous zoom (or right-click the chart). Double-click shows everything. Shift + wheel or middle-drag pans."
                  @click=${() => this._zoomBack()}
                >${iconZoomOut}</button>`
              : nothing}
            <div class="seg" role="group" aria-label="Chart interaction mode">
              <button
                type="button"
                class="icon"
                aria-pressed=${this._mode === "zoom"}
                aria-label="Zoom"
                title="Zoom: drag across the chart to zoom in, click to zoom back out. Right-drag measures."
                @click=${() => (this._mode = "zoom")}
              >${iconZoomIn}</button>
              <button
                type="button"
                class="icon"
                aria-pressed=${this._mode === "measure"}
                aria-label="Measure"
                title="Measure: drag across the chart. Ctrl or Shift + drag adds a range. Right-drag zooms, right-click zooms back out."
                @click=${() => (this._mode = "measure")}
              >${iconMeasure}</button>
            </div>
            <button
              type="button"
              class="icon plain"
              aria-pressed=${this._showTimes}
              aria-label="Enter times"
              title="Type a start and end time instead of dragging"
              @click=${() => (this._showTimes = !this._showTimes)}
            >${iconClock}</button>
          </div>
        </div>

        ${problems.length > 0
          ? html`<div class="${allBad ? "state error" : "problems"}" role="alert">
              ${runtime.length === 1
                ? problems[0]!.problem
                : html`<ul>${problems.map((r) => html`<li>${r.name}: ${r.problem}</li>`)}</ul>`}
            </div>`
          : nothing}
        ${allBad ? nothing : this._renderBody()}
      </ha-card>
    `;
  }

  private _renderBody(): TemplateResult {
    const cfg = this._config!;
    const load = this._load;
    if (load.kind === "idle" || load.kind === "loading") {
      return html`<div class="state" role="status">Loading history...</div>`;
    }
    if (load.kind === "error") {
      return html`<div class="state error" role="alert">${load.message}</div>`;
    }
    const empty = !this._chartSeries.some((s) => hasData(s.points));
    return html`
      ${empty ? html`<div class="state" role="status">No history in this period.</div>` : nothing}
      <div class="chartwrap">
        <ha-power-measure-chart
          .series=${this._chartSeries}
          .view=${this._view}
          .bounds=${this._window}
          .selections=${this._selections}
          .addArmed=${this._addArmed}
          .mode=${this._mode}
          .tou=${cfg.tou}
          .touZone=${this._touZone}
          .timeZone=${this._tz}
          .locale=${this._lang}
          .strokeWidth=${cfg.strokeWidth}
          @ranges-changed=${(e: CustomEvent<RangesChangedDetail>) => this._onRangesChanged(e)}
          @zoom-selected=${(e: CustomEvent<ZoomSelectedDetail>) => this._onZoomSelected(e)}
          @zoom-back=${() => this._zoomBack()}
          @view-changed=${(e: CustomEvent<ViewChangedDetail>) => this._onViewChanged(e)}
          @dblclick=${() => this._resetZoom()}
        ></ha-power-measure-chart>
      </div>
      ${this._renderResult(cfg)}
      ${this._showTimes ? this._renderManual() : nothing}
      ${cfg.debug ? this._renderDebug() : nothing}
    `;
  }

  /** "10:00 - 11:00 AM" for one range, "3 ranges" for several. */
  private _rangesLabel(sels: readonly TimeRange[]): string {
    if (sels.length === 1) return formatRangeLabel(sels[0]!.startMs, sels[0]!.endMs, this._tz, this._lang);
    return `${sels.length} ranges`;
  }

  private _head(sels: readonly TimeRange[], info: TemplateResult, duration?: string): TemplateResult {
    return html`
      <div class="row1">
        <span class="left">
          <span class="range">${this._rangesLabel(sels)}</span>
          ${duration ? html`<span class="dur">${duration}</span>` : nothing}
          ${info}
        </span>
        <span class="actions">
          ${sels.length > 1
            ? html`<span class="seg small" role="group" aria-label="Several ranges">
                <button
                  type="button"
                  aria-pressed=${this._combine === "total"}
                  title="Add the ranges up"
                  @click=${() => (this._combine = "total")}
                >Add up</button>
                <button
                  type="button"
                  aria-pressed=${this._combine === "compare"}
                  title="Show the ranges side by side"
                  @click=${() => (this._combine = "compare")}
                >Compare</button>
              </span>`
            : nothing}
          <button
            type="button"
            class="icon plain add"
            aria-pressed=${this._addArmed}
            aria-label="Add a range"
            title="Add another range: drag again (or hold Ctrl or Shift while dragging)"
            @click=${() => (this._addArmed = !this._addArmed)}
          >${iconPlus}</button>
          <button type="button" class="plain clear" @click=${() => this._clear()}>Clear</button>
        </span>
      </div>`;
  }

  /** Nothing selected: nothing shown. */
  private _renderResult(cfg: ResolvedConfig): TemplateResult | typeof nothing {
    const m = this._measure;
    const sels = this._selections;
    if (m.kind === "idle" || sels.length === 0) return nothing;
    if (m.kind === "loading") {
      return html`<div class="result" role="status" aria-live="polite">
        <div class="row1"><span class="range">${this._rangesLabel(sels)}</span></div>
        <div class="note">Calculating...</div>
      </div>`;
    }
    const compare = this._combine === "compare" && sels.length > 1;
    if (m.results.length === 1) {
      return compare ? this._renderCompareSingle(cfg, sels, m.results[0]!) : this._renderSingle(cfg, sels, m.results[0]!);
    }
    return this._renderRangesTable(cfg, sels, m.results, compare ? "compare" : "total");
  }

  /** Signed change, such as "+1.3 C". */
  private _signed(value: number, unit: string): string {
    return `${value > 0 ? "+" : ""}${formatValue(value, unit, this._lang)}`;
  }

  /** The one-line summary of a range of a result, for the (i): its total, or for a level its average. */
  private _partText(p: QuantityResult): string {
    const lang = this._lang;
    if (p.info.kind === "level") return p.averageValue === null ? "no data" : `average ${formatValue(p.averageValue, p.info.unit, lang)}`;
    const qty = p.consumptionQty ?? p.signedQty;
    return qty === null ? "no data" : formatQty(qty, p.info.qtyUnit ?? "", lang);
  }

  /** Extremes and change (levels), or the peak (rates), for the (i). */
  private _extremeLines(r: QuantityResult): string[] {
    const lang = this._lang;
    const u = r.info.unit;
    if (r.info.kind === "level") {
      const lines: string[] = [];
      if (r.minValue !== null && r.maxValue !== null) {
        lines.push(`Lowest ${formatValue(r.minValue, u, lang)}, highest ${formatValue(r.maxValue, u, lang)}.`);
      }
      if (!r.parts && r.firstValue !== null && r.lastValue !== null) {
        lines.push(`From ${formatValue(r.firstValue, u, lang)} to ${formatValue(r.lastValue, u, lang)} (${this._signed(r.lastValue - r.firstValue, u)}).`);
      }
      return lines;
    }
    if (r.info.kind === "rate" && r.maxValue !== null) return [`Peak ${formatValue(r.maxValue, u, lang)}.`];
    return [];
  }

  /** What the (i) says about one result: where it came from and anything worth knowing. */
  private _notesFor(r: QuantityResult, costLines: readonly string[] = []): string[] {
    const lines = [`Source: ${sourceLabel(r)}${r.quality === "estimated" ? " (estimated)" : ""}.`];
    lines.push(...this._extremeLines(r));
    lines.push(...costLines);
    lines.push(...r.warnings);
    if (r.parts) {
      r.parts.forEach((p, i) => {
        lines.push(`Range ${i + 1}: ${formatRangeLabel(p.range.startMs, p.range.endMs, this._tz, this._lang)}, ${this._partText(p)}`);
      });
    }
    return lines;
  }

  /** Cost of one result: time-of-use when a schedule is configured, else the flat rate; null when it cannot be priced. */
  private _costOf(cfg: ResolvedConfig, r: QuantityResult): CostInfo | null {
    if (!r.info.isEnergy || r.consumptionQty === null) return null;
    const lang = this._lang;
    if (cfg.tou) {
      const c = touCost(r.tiers, cfg.tou);
      if (!c) return null;
      return {
        amount: c.total,
        label: "Estimated cost at time-of-use rates",
        lines: c.lines.map(
          (l) => `${l.name}: ${formatKwh(l.kwh, lang)} x ${formatRate(l.rate, cfg.currency, lang)} = ${formatCost(l.cost, cfg.currency, lang)}`,
        ),
      };
    }
    if (cfg.rate?.ok === true) {
      const amount = estimateCost(r.consumptionQty, cfg.rate.rate);
      if (amount === null) return null;
      return { amount, label: `Estimated cost at ${formatRate(cfg.rate.rate, cfg.currency, lang)}/kWh, flat`, lines: [] };
    }
    return null;
  }

  /** "~ " in front of a number that is an estimate (bridged gaps, statistics, partial coverage). */
  private _approx(r: QuantityResult): string {
    return r.quality !== "complete" || r.source !== "raw" || r.filledSeconds > 0 ? "~ " : "";
  }

  private _disclaimer(r: QuantityResult): string {
    return r.info.isEnergy ? DISCLAIMER : "Estimated from the recorded readings.";
  }

  private _renderSingle(cfg: ResolvedConfig, sel: readonly TimeRange[], res: SeriesResult): TemplateResult {
    if (res.error !== null || res.outcome === null) {
      return html`<div class="result" role="alert">
        ${this._head(sel, this._info("single", [res.error ?? "Something went wrong."], true, true))}
        ${this._renderTip()}
      </div>`;
    }
    const r = res.outcome.best;
    const unit = r.info;
    const isLevel = unit.kind === "level";
    if (r.quality === "unavailable" || r.averageValue === null || (!isLevel && r.signedQty === null)) {
      return html`
        <div class="result" role="status" aria-live="polite">
          ${this._head(sel, this._info("single", r.warnings, true, true))}
          <div class="metrics"><div class="metric"><div class="value">No data</div><div class="label">No trustworthy estimate for this range</div></div></div>
          ${this._renderTip()}
        </div>`;
    }

    const lang = this._lang;
    const isConsumption = isLevel || r.consumptionQty !== null;
    const qty = isLevel ? null : (r.consumptionQty ?? r.signedQty);
    const rate = cfg.rate;
    const useCost = res.rt.spec.cost && unit.isEnergy;
    const priced = cfg.tou !== null || rate?.ok === true;
    const costInfo = useCost && isConsumption ? this._costOf(cfg, r) : null;
    const approx = this._approx(r);
    const represented = r.coveredSeconds + r.filledSeconds;
    const duration =
      r.quality === "partial"
        ? `${formatDuration(represented)} of ${formatDuration(r.durationSeconds)}`
        : formatDuration(r.durationSeconds);
    const icon = this._info("single", [...this._notesFor(r, costInfo?.lines ?? []), this._disclaimer(r)], !r.reliable, true);

    const tiles = isLevel
      ? html`
          <div class="metric"><div class="value">${approx}${formatValue(r.averageValue, unit.unit, lang)}</div><div class="label">Average</div></div>
          ${r.minValue !== null ? html`<div class="metric"><div class="value">${formatValue(r.minValue, unit.unit, lang)}</div><div class="label">Lowest</div></div>` : nothing}
          ${r.maxValue !== null ? html`<div class="metric"><div class="value">${formatValue(r.maxValue, unit.unit, lang)}</div><div class="label">Highest</div></div>` : nothing}
          ${!r.parts && r.firstValue !== null && r.lastValue !== null
            ? html`<div class="metric"><div class="value">${this._signed(r.lastValue - r.firstValue, unit.unit)}</div><div class="label">Change</div></div>`
            : nothing}`
      : html`
          <div class="metric"><div class="value">${approx}${formatQty(qty as number, unit.qtyUnit ?? "", lang)}</div><div class="label">${isConsumption ? unit.qtyLabel : `Net ${unit.qtyLabel.toLowerCase()} (signed)`}</div></div>
          <div class="metric"><div class="value">${duration}</div><div class="label">${r.quality === "partial" ? "Known of selected" : "Duration"}</div></div>
          <div class="metric"><div class="value">${formatAverage(unit, r.averageValue, lang)}</div><div class="label">${averageLabel(unit)}</div></div>
          ${costInfo !== null
            ? html`<div class="metric"><div class="value">${approx}${formatCost(costInfo.amount, cfg.currency, lang)}</div><div class="label">${costInfo.label}</div></div>`
            : nothing}`;

    return html`
      <div class="result" role="status" aria-live="polite">
        ${this._head(sel, icon, isLevel ? duration : undefined)}
        <div class="metrics">${tiles}</div>
        ${useCost && rate?.ok === false ? html`<div class="note">Cost not shown: ${rate.reason}.</div>` : nothing}
        ${useCost && priced && !isConsumption ? html`<div class="note">Cost not shown: readings include negative values, so this is a net amount, not consumption.</div>` : nothing}
        ${this._renderTip()}
      </div>`;
  }

  /**
   * One series' figures for one result, as table cells. `r` is the whole result (Add up) or one range of it (Compare).
   * The total carries a variant for each fitting step (see `_fitTable`): the number, a briefer number, and the unit apart.
   */
  private _cells(cfg: ResolvedConfig, res: SeriesResult, r: QuantityResult | undefined, showCost: boolean, label?: string, unitApart = false): SeriesCells {
    const info = res.rt.info;
    const isLevel = info?.kind === "level";
    if (res.error || !r || r.quality === "unavailable" || r.averageValue === null || (!isLevel && r.signedQty === null)) {
      return { ok: false, label: label ?? (res.error ? "Error" : "No data") };
    }
    const lang = this._lang;
    const isConsumption = isLevel || r.consumptionQty !== null;
    const qty = isLevel ? null : (r.consumptionQty ?? r.signedQty);
    const approx = this._approx(r);
    const costInfo = showCost && res.rt.spec.cost && isConsumption ? this._costOf(cfg, r) : null;
    const unit = r.info.qtyUnit ?? "";
    // `unitApart`: all the totals share one unit, so it can move into the column head when space is short.
    const apart = unitApart && unit !== "";
    return {
      ok: true,
      isLevel,
      total: isLevel
        ? null
        : html`<span class="n">${approx}${formatQty(qty as number, apart ? "" : unit, lang)}</span><span class="n-b">${approx}${formatQtyBrief(qty as number, lang)}</span>${apart ? html`<span class="u"> ${unit}</span>` : nothing}${isConsumption ? nothing : html` <span class="tag">net</span>`}`,
      average: `${isLevel ? approx : ""}${formatAverage(r.info, r.averageValue, lang)}`,
      cost: costInfo !== null ? `${approx}${formatCost(costInfo.amount, cfg.currency, lang)}` : "-",
      costLines: costInfo?.lines ?? [],
    };
  }

  /** What a series row has to say beyond its numbers (source, doubts, extremes, cost working); null for plain clean raw history. */
  private _rowNotes(cfg: ResolvedConfig, res: SeriesResult, showCost: boolean): { lines: string[]; caution: boolean } | null {
    const r = res.outcome?.best;
    const cells = this._cells(cfg, res, r, showCost);
    if (!cells.ok) return { lines: res.error ? [res.error] : (r?.warnings ?? ["No readings cover this range."]), caution: true };
    const remarkable = cells.isLevel || r!.quality !== "complete" || r!.warnings.length > 0 || cells.costLines.length > 0;
    return remarkable ? { lines: this._notesFor(r!, cells.costLines), caution: !r!.reliable } : null;
  }

  private _seriesDot(res: SeriesResult): TemplateResult {
    return html`<span class="dot" style=${styleMap({ background: res.rt.spec.color })}></span>`;
  }

  /** Tooltips on a table's dots and pills only help once something is hidden: from the first fitting step on, or when a name is cut short. */
  private readonly _tipWhenShrunk = (el: HTMLElement): boolean => {
    const table = el.closest("table");
    if (!table) return false;
    if ((table.dataset.fit ?? "") !== "" && el.closest("td.name") === null) return true; // a range pill: its length or times may be hidden
    const nm = el.closest(".namebox")?.querySelector<HTMLElement>(".nm");
    return table.classList.contains("fp") || (!!nm && nm.offsetParent !== null && nm.scrollWidth > nm.clientWidth);
  };

  /**
   * The first cell of a series row: the dot, the name (cut short with "..." when the table is tight, or hidden at the
   * smallest steps), and an (i) when there are notes. The dot is the button: when the name is not fully shown, hover,
   * focus or a tap on it shows the whole name and the notes.
   */
  private _seriesCell(res: SeriesResult, i: number, notes: { lines: string[]; caution: boolean } | null): TemplateResult {
    const name = res.rt.name;
    const content = html`${this._seriesDot(res)}<span class="sr-only">${name}</span>`;
    return html`<td class="name"><div class="namebox">${this._hint(`row${i}`, [name, ...(notes?.lines ?? [])], notes?.caution ?? false, content, "dotbtn", false, name, this._tipWhenShrunk)}<span class="nm" title=${name}>${name}</span>${notes ? this._info(`row${i}`, notes.lines, notes.caution) : nothing}</div></td>`;
  }

  /** The column heads that depend on which series are shown. */
  private _multiHeads(cfg: ResolvedConfig, results: SeriesResult[]) {
    const rate = cfg.rate;
    const anyCost = results.some((x) => x.rt.spec.cost && x.rt.info?.isEnergy);
    const priced = cfg.tou !== null || rate?.ok === true;
    const infos = results.map((x) => x.rt.info).filter((i): i is UnitInfo => i !== null);
    const totalInfos = infos.filter((i) => i.kind !== "level");
    const sameOrDefault = (labels: string[], fallback: string): string => (new Set(labels).size === 1 ? labels[0]! : fallback);
    const units = new Set(totalInfos.map((i) => i.qtyUnit ?? ""));
    return {
      anyCost,
      showCost: priced && anyCost,
      hasTotals: totalInfos.length > 0,
      totalHead: sameOrDefault(totalInfos.map((i) => i.qtyLabel), "Total"),
      averageHead: sameOrDefault(infos.map((i) => averageLabel(i)), "Average"),
      /** The one unit all the totals are in, when they share one (it can then stand in the head instead of in every cell). */
      uniformUnit: units.size === 1 && !units.has("") ? [...units][0]! : null,
    };
  }

  /** A column head with a variant for each fitting step: full, short, and tiny (a symbol or a unit; the tooltip has the full text). */
  private _th(full: string, cls = "num", short = full, tiny = short): TemplateResult {
    return html`<th class=${cls} title=${full}><span class="h-f">${full}</span><span class="h-s">${short}</span><span class="h-t">${tiny}</span></th>`;
  }

  private _avgHead(full: string, cls = "num"): TemplateResult {
    return this._th(full, cls, full.replace(/^Average/, "Avg"), "Avg");
  }

  private _general(): TemplateResult {
    return this._info("general", ["Each series is measured separately and never summed.", DISCLAIMER], false, true);
  }

  /** A numbered pill like the tab on the chart, so a column or row can be matched with its band. */
  private _badge(n: number): TemplateResult {
    return html`<span class="badge" aria-hidden="true">${n}</span>`;
  }

  private _rangeTitle(r: TimeRange): string {
    return formatRangeLabel(r.startMs, r.endMs, this._tz, this._lang);
  }

  /**
   * The head of a column group: the pill (a button: hover or tap gives the times and length once they are not all shown),
   * then the range's times in full or short, then its length; the fitting steps drop these one by one.
   */
  private _groupHead(g: ColumnGroup, span: number): TemplateResult {
    const cls = `badge${g.all ? " all" : ""}`;
    const pill = this._hint(`grp${g.pill}`, g.lines, false, html`${g.pill}`, cls, false, g.lines.join(", "), this._tipWhenShrunk);
    return html`<th class="gstart" colspan=${span}>${pill}${g.text ? html`<span class="rt rt-f">${g.text}</span><span class="rt rt-s">${g.short}</span>` : nothing}<span class="dur">${g.dur}</span></th>`;
  }

  /**
   * Several series over several ranges. ONE table for both views, so switching only swaps the columns on the right:
   * Add up has a single "All" column group; Compare has a group per range. A row per series, always.
   * Every step of `_fitTable` has its variant in the markup (CSS shows the one in force), so trying steps is instant.
   */
  private _renderRangesTable(cfg: ResolvedConfig, sel: readonly TimeRange[], results: SeriesResult[], mode: "total" | "compare"): TemplateResult {
    const rate = cfg.rate;
    const { anyCost, showCost, hasTotals, totalHead, averageHead, uniformUnit } = this._multiHeads(cfg, results);
    const span = (hasTotals ? 1 : 0) + 1 + (showCost ? 1 : 0);
    const compare = mode === "compare";
    const duration = formatDuration(sel.reduce((t, r) => t + (r.endMs - r.startMs), 0) / 1000);
    const grouped = sel.length > 1;

    const groups: ColumnGroup[] = compare
      ? sel.map((r, j) => {
          const dur = formatDuration((r.endMs - r.startMs) / 1000);
          const full = this._rangeTitle(r);
          return { pill: String(j + 1), all: false, text: full, short: formatRangeShort(r.startMs, r.endMs, this._tz, this._lang), dur, lines: [full, dur], pick: (res) => res.outcome?.best.parts?.[j] };
        })
      : [{ pill: "All", all: true, text: "", short: "", dur: duration, lines: [`All ${sel.length} ranges added up`, duration], pick: (res) => res.outcome?.best }];

    const rows = results.map((res, i) => {
      const name = this._seriesCell(res, i, this._rowNotes(cfg, res, showCost));
      const cellsOf = groups.map((g) => {
        const part = g.pick(res);
        const cells = this._cells(cfg, res, part, showCost, res.error ? "Error" : part ? "No data" : "-", uniformUnit !== null);
        if (!cells.ok) return html`<td class="num muted gstart" colspan=${span}>${cells.label}</td>`;
        return html`
          ${hasTotals ? (cells.total ? html`<td class="num gstart">${cells.total}</td>` : html`<td class="num muted gstart">-</td>`) : nothing}
          <td class="num ${hasTotals ? "" : "gstart"}">${cells.average}</td>
          ${showCost ? html`<td class="num">${cells.cost}</td>` : nothing}`;
      });
      return html`<tr>${name}${cellsOf}</tr>`;
    });

    const subHeads = html`${hasTotals ? this._th(totalHead, "num gstart", totalHead, uniformUnit ?? totalHead) : nothing}${this._avgHead(averageHead, hasTotals ? "num" : "num gstart")}${showCost ? this._th("Est. cost", "num", "Est. cost", "Cost") : nothing}`;
    const seriesHead = html`<span class="shide">Series</span>`;
    const head = grouped
      ? html`<tr class="groups"><th class="name" rowspan="2">${seriesHead}</th>${groups.map((g) => this._groupHead(g, span))}</tr>
             <tr class="subs">${groups.map(() => subHeads)}</tr>`
      : html`<tr class="subs"><th class="name">${seriesHead}</th>${subHeads}</tr>`;

    return html`
      <div class="result" role="status" aria-live="polite">
        ${this._head(sel, this._general(), duration)}
        <div class="scroll">
          <table class="multi ranges ${compare ? "compare" : ""}" data-fit="" ?data-uu=${uniformUnit !== null}>
            <thead>${head}</thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${anyCost && rate?.ok === false ? html`<div class="note">Cost not shown: ${rate.reason}.</div>` : nothing}
        ${this._renderTip()}
      </div>`;
  }

  /** One series, several ranges, side by side: a row per range. */
  private _renderCompareSingle(cfg: ResolvedConfig, sel: readonly TimeRange[], res: SeriesResult): TemplateResult {
    const lang = this._lang;
    const best = res.outcome?.best;
    const info = res.rt.info;
    if (res.error !== null || !best || !info) {
      return html`<div class="result" role="alert">
        ${this._head(sel, this._info("single", [res.error ?? "Something went wrong."], true, true))}
        ${this._renderTip()}
      </div>`;
    }
    const isLevel = info.kind === "level";
    const useCost = res.rt.spec.cost && info.isEnergy && (cfg.tou !== null || cfg.rate?.ok === true);
    const duration = formatDuration(sel.reduce((t, r) => t + (r.endMs - r.startMs), 0) / 1000);
    const unit = info.qtyUnit ?? "";
    const apart = !isLevel && unit !== "";
    const heads = isLevel
      ? html`${this._th("Average", "num gstart")}${this._th("Lowest")}${this._th("Highest")}${this._th("Change")}`
      : html`${this._th(info.qtyLabel, "num gstart", info.qtyLabel, apart ? unit : info.qtyLabel)}${this._th("Duration", "num", "Duration", "Time")}${this._avgHead(averageLabel(info))}${useCost ? this._th("Est. cost", "num", "Est. cost", "Cost") : nothing}`;
    const columns = isLevel ? 4 : 3 + (useCost ? 1 : 0);
    const noData = (r: QuantityResult | undefined): boolean =>
      !r || r.quality === "unavailable" || r.averageValue === null || (!isLevel && r.signedQty === null);

    const rows = sel.map((range, j) => {
      const r = best.parts?.[j];
      const full = this._rangeTitle(range);
      const dur = formatDuration((range.endMs - range.startMs) / 1000);
      const short = formatRangeShort(range.startMs, range.endMs, this._tz, lang);
      const pill = this._hint(`rng${j}`, [full, dur], false, html`${j + 1}`, "badge", false, `${full}, ${dur}`, this._tipWhenShrunk);
      const name = html`<td class="name"><div class="namebox">${pill}<span class="nm nm-f" title=${full}>${full}</span><span class="nm nm-s">${short}</span></div></td>`;
      if (!r || noData(r)) return html`<tr>${name}<td class="num muted gstart" colspan=${columns}>No data</td></tr>`;
      const approx = this._approx(r);
      if (isLevel) {
        const change = r.firstValue !== null && r.lastValue !== null ? this._signed(r.lastValue - r.firstValue, info.unit) : "-";
        return html`<tr>${name}
          <td class="num gstart">${approx}${formatValue(r.averageValue as number, info.unit, lang)}</td>
          <td class="num">${r.minValue !== null ? formatValue(r.minValue, info.unit, lang) : "-"}</td>
          <td class="num">${r.maxValue !== null ? formatValue(r.maxValue, info.unit, lang) : "-"}</td>
          <td class="num">${change}</td></tr>`;
      }
      const isConsumption = r.consumptionQty !== null;
      const qty = r.consumptionQty ?? r.signedQty;
      const represented = r.coveredSeconds + r.filledSeconds;
      const d = r.quality === "partial" ? `${formatDuration(represented)} of ${formatDuration(r.durationSeconds)}` : formatDuration(r.durationSeconds);
      const cost = useCost && isConsumption ? this._costOf(cfg, r) : null;
      return html`<tr>${name}
        <td class="num gstart"><span class="n">${approx}${formatQty(qty as number, apart ? "" : unit, lang)}</span><span class="n-b">${approx}${formatQtyBrief(qty as number, lang)}</span>${apart ? html`<span class="u"> ${unit}</span>` : nothing}${isConsumption ? nothing : html` <span class="tag">net</span>`}</td>
        <td class="num">${d}</td>
        <td class="num">${formatAverage(info, r.averageValue as number, lang)}</td>
        ${useCost ? html`<td class="num">${cost ? `${approx}${formatCost(cost.amount, cfg.currency, lang)}` : "-"}</td>` : nothing}</tr>`;
    });

    return html`
      <div class="result" role="status" aria-live="polite">
        ${this._head(sel, this._info("single", [...this._notesFor(best), this._disclaimer(best)], !best.reliable, true), duration)}
        <div class="scroll">
          <table class="multi ranges compare single" data-fit="" data-uu>
            <thead><tr><th class="name"><span class="shide">Range</span></th>${heads}</tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        ${this._renderTip()}
      </div>`;
  }

  /** One Start / End pair per measured range (numbered like the tabs on the chart); a single empty pair when none. */
  private _renderManual(): TemplateResult {
    const sels = this._selections;
    const rows: Array<TimeRange | null> = sels.length > 0 ? sels : [null];
    const several = sels.length > 1;
    return html`
      <div class="manual">
        ${rows.map(
          (sel, i) => html`<div
            class="mrow"
            @change=${(e: Event) => this._onTimesChange(e, sel ? i : -1)}
            @focusout=${(e: FocusEvent) => this._onTimesBlur(e, sel ? i : -1)}
          >
            ${several ? html`<span class="badge" aria-hidden="true">${i + 1}</span>` : nothing}
            <div class="pair">
              <label>Start<input type="datetime-local" name="start" step="1" aria-label=${several ? `Range ${i + 1} start` : nothing} .value=${sel ? this._inputValue(sel.startMs) : ""} /></label>
              <label>End<input type="datetime-local" name="end" step="1" aria-label=${several ? `Range ${i + 1} end` : nothing} .value=${sel ? this._inputValue(sel.endMs) : ""} /></label>
            </div>
          </div>`,
        )}
        ${this._manualError ? html`<div class="err" role="alert">${this._manualError}</div>` : nothing}
      </div>`;
  }

  private _renderDebug(): TemplateResult {
    const m = this._measure;
    const cfg = this._config!;
    const iso = (ms: number): string => new Date(ms).toISOString();
    const info: Record<string, unknown> = {
      version: VERSION,
      series: cfg.series.map((s) => s.entity),
      refreshMinutes: cfg.refreshMinutes,
      window: this._window && { startUtc: iso(this._window.startMs), endUtc: iso(this._window.endMs) },
      loadTimingMs: this._timing,
      rawStatesLoaded: this._rawByEntity
        ? Object.fromEntries([...this._rawByEntity].map(([id, s]) => [id, s.length]))
        : null,
    };
    if (m.kind === "ready") {
      info.results = m.results.map((res) => {
        const r = res.outcome?.best;
        return {
          entity: res.rt.spec.entity,
          error: res.error,
          selections: (r?.parts ?? (r ? [r] : [])).map((p) => ({ startUtc: iso(p.range.startMs), endUtc: iso(p.range.endMs) })),
          chosen: r && {
            source: r.source,
            quality: r.quality,
            reliable: r.reliable,
            calculatedFrom: r.calculatedFrom,
            coveredSeconds: r.coveredSeconds,
            filledSeconds: r.filledSeconds,
            unfilledSeconds: r.unfilledSeconds,
            coverageRatio: r.coverageRatio,
            exactSignedKwh: r.signedQty,
            partialBins: r.partialBins,
            gaps: r.gaps.map((g) => ({ startUtc: iso(g.startMs), endUtc: iso(g.endMs) })),
          },
          tried: res.outcome?.tried.map((t) => ({ source: t.source, quality: t.quality, reliable: t.reliable, coverage: t.coverageRatio, kwh: t.signedQty })),
        };
      });
    }
    return html`<pre class="debug">${JSON.stringify(info, null, 2)}</pre>`;
  }

  static override styles = cardStyles;
}

// The Home Assistant custom card: icon toolbar + chart + (only when something is
// selected) a result panel. Thin by design: data access, math and chart live
// elsewhere. Several series can share the chart; each is measured SEPARATELY and
// the results are never summed.

import { html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { PowerMeasureChart } from "../chart/history-chart";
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
import { NEGLIGIBLE_FILLED_FRACTION, sourceLabel } from "../data/coverage";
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
  sameDay,
  utcMsToLocalInput,
  zoneOffsetMs,
} from "../ui/format";
import { VERSION } from "../version";
import { parseConfig, type ResolvedConfig, type ResolvedSeries } from "./config";
import { iconClock, iconClose, iconInfo, iconMeasure, iconPlus, iconZoomIn, iconZoomOut } from "./icons";
import { cardStyles } from "./styles";

// The card's chart, under its own name (0.9.0: the chart module no longer registers itself; see src/lib.ts).
if (!customElements.get("ha-power-measure-chart")) customElements.define("ha-power-measure-chart", PowerMeasureChart);

/** Up to this many hours the raw history is fetched once and reused for every selection. */
const RAW_WINDOW_MAX_HOURS = 48;

/**
 * Compact mode (`compact: true`): the card is a plain graph until it is touched. The chart is 168 px, which with
 * the 8 px padding is 184 px: exactly three rows of the sections grid (56 px rows, 8 px gaps). A selection opens
 * the full result panel under it, as on the full card; with `fixed_height: true` the result is one line over the
 * time axis instead and the card never grows.
 */
const COMPACT_CHART_HEIGHT = 168;
const COMPACT_PADDING = 8;
const GRID_ROW_PX = 56;
const GRID_GAP_PX = 8;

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
  /** The full times carry dates that the short form drops. */
  dated: boolean;
  pick: (res: SeriesResult) => QuantityResult | undefined;
}

/** What a tooltip says: fixed lines, or lines decided when it opens (from what is on screen then). None: it does not open. */
type TipLines = string[] | ((el: HTMLElement) => string[]);

/** The one shared tooltip behind every (i) icon. Positioned inside the result panel. */
interface TipState {
  owner: string;
  /** Exactly one of left / right is set: from the icon rightward, or leftward when that would leave the panel. */
  left: number | null;
  right: number | null;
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
    _engaged: { state: true },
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
  /** Compact mode, touch: the card was tapped, so its toolbar stays up until a tap lands somewhere else. */
  declare _engaged: boolean;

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
  /** The result table being watched for size changes that no card resize announces (a late font, new content). */
  private _watched: Element | null = null;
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
    this._engaged = false;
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

  /** The chart's height in px when it is fixed: the `height` option, else the compact height; null leaves it to the chart. */
  private _chartHeight(cfg: ResolvedConfig): number | null {
    return cfg.height ?? (cfg.compact ? COMPACT_CHART_HEIGHT : null);
  }

  /** Compact: the card's height in px with nothing selected (with `fixed_height`, always; the debug drawer adds to it). */
  private _compactHeight(cfg: ResolvedConfig): number {
    return (this._chartHeight(cfg) ?? COMPACT_CHART_HEIGHT) + 2 * COMPACT_PADDING;
  }

  getCardSize(): number {
    const cfg = this._config;
    return cfg?.compact ? Math.ceil(this._compactHeight(cfg) / 50) : 6;
  }

  /**
   * Sections-layout hint: span the full section width with automatic height.
   * (The chart is drawn by pixel width, so a wider card means finer selection.)
   * A compact card of a fixed height asks for the rows that hold it.
   */
  getGridOptions(): { columns: "full"; rows: number | "auto"; min_columns: number; min_rows?: number } {
    const cfg = this._config;
    if (cfg?.fixedHeight && !cfg.debug) {
      const rows = Math.ceil((this._compactHeight(cfg) + GRID_GAP_PX) / (GRID_ROW_PX + GRID_GAP_PX));
      return { columns: "full", rows, min_columns: 6, min_rows: rows };
    }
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
    document.removeEventListener("pointerdown", this._onDocPointerDown, true);
  }

  /** Compact mode: a press anywhere outside the card puts its toolbar away again. */
  private readonly _onDocPointerDown = (e: PointerEvent): void => {
    if (this._engaged && !e.composedPath().includes(this)) this._engaged = false;
  };

  override connectedCallback(): void {
    super.connectedCallback();
    // Whether a result table has room is decided from the card's own width.
    this._resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = requestAnimationFrame(() => this._fitAll());
    });
    this._resizeObserver.observe(this);
    document.addEventListener("pointerdown", this._onDocPointerDown, true);
    this._syncTimer();
    this._maybeLoad();
  }

  protected override shouldUpdate(_changed: PropertyValues): boolean {
    return this._config !== null;
  }

  protected override updated(_changed: PropertyValues): void {
    this._fitAll();
  }

  private _fitAll(): void {
    this._fitHead();
    this._fitTable();
    this._fitStrip();
  }

  /**
   * The head of the result panel stays on one line: when it is short of room the times go short (h1), then Clear
   * becomes an x (h2), and only then does it wrap (h3).
   */
  private _fitHead(): void {
    const row = this.renderRoot.querySelector<HTMLElement>(".result:not(.strip) .row1");
    if (!row) return;
    for (let level = 0; level <= 3; level++) {
      for (let i = 1; i <= 3; i++) row.classList.toggle(`h${i}`, level >= i);
      if (row.scrollWidth <= row.clientWidth) break;
    }
  }

  /**
   * Fitting the compact card's one-line result. Same rule as the table: show everything if it fits, give up the
   * cheapest thing first, scroll last. The line's `data-fit` is how much was given up (classes f1..f5 add up, and
   * CSS hides the parts):
   *   0  everything: the range's times, its length, every series' name and figure
   *   1  no times (the band on the chart shows them, and the (i) has them); then names are cut to exactly the
   *      room that is left (`--nm-cap`), as long as each keeps about six letters
   *   2  names become their dots (hover, focus or tap a figure names it); one series: no average
   *   3  fewer digits, and the unit once instead of after every figure
   *   4  no length (the band shows it)
   *   5  only the main figure of each series (no cost, no extremes: the tooltips have them)
   * Beyond that it scrolls sideways.
   */
  private static readonly MIN_STRIP_NAME_PX = 46;

  private _fitStrip(): void {
    const line = this.renderRoot.querySelector<HTMLElement>(".strip .line");
    if (!line) return;
    const set = (level: number, cap: number | null): void => {
      line.dataset.fit = String(level);
      for (let i = 1; i <= 5; i++) line.classList.toggle(`f${i}`, level >= i);
      if (cap === null) line.style.removeProperty("--nm-cap");
      else line.style.setProperty("--nm-cap", `${cap}px`);
    };
    /** How many pixels the line is short by (nothing in it shrinks by itself). */
    const missing = (): number => line.scrollWidth - line.clientWidth;
    set(0, null);
    if (missing() <= 1) return;
    set(1, null);
    const short = missing();
    if (short <= 1) return;
    // Names give exactly what is missing: the longest are cut first, down to one common width.
    const widths = [...line.querySelectorAll<HTMLElement>(".chip .nm")].map((n) => n.getBoundingClientRect().width).sort((a, b) => a - b);
    let room = widths.reduce((t, w) => t + w, 0) - short - 1;
    let cap = 0;
    for (const [i, w] of widths.entries()) {
      cap = room / (widths.length - i);
      if (w > cap) break; // this name and every longer one is cut to `cap`
      room -= w; // short enough to stay whole
    }
    cap = Math.floor(cap);
    if (widths.length > 0 && cap >= PowerMeasureCard.MIN_STRIP_NAME_PX) {
      set(1, cap);
      if (missing() <= 1) return;
    }
    for (let level = 2; level <= 5; level++) {
      set(level, null);
      if (missing() <= 1) return;
    }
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
    if (this._watched !== (table ?? null)) {
      if (this._watched) this._resizeObserver?.unobserve(this._watched);
      if (table) this._resizeObserver?.observe(table);
      this._watched = table ?? null;
    }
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

    /** How many pixels the table is too wide for its frame (0 or less: it fits, no scrollbar). Layout pixels only. */
    const over = (): number => Math.max(table.offsetWidth, scroll.scrollWidth) - scroll.clientWidth;
    const smallest = PowerMeasureCard.fitFlags(PowerMeasureCard.FIT_SMALLEST).join(" ");

    // The same table at the same width: nothing to decide again (a tooltip opening re-renders the card), unless
    // it has grown since (a font that arrived late, for one) and no longer fits.
    const key = [table, (panel.parentElement ?? this).clientWidth, this._combine, this._measure, this._selections];
    if (this._fitKey && key.every((k, i) => k === this._fitKey![i])) {
      apply(this._fitFlags, this._fitCap);
      if (over() <= 0 || this._fitFlags.join(" ") === smallest) return;
    }

    /** Does this combination fit? With cut names, how much may the names keep (null: none cut)? */
    const test = (lv: readonly number[], atLeast = 0): { fits: boolean; cap: number | null } => {
      const flags = PowerMeasureCard.fitFlags(lv);
      apply(flags, null);
      const missing = over();
      if (missing <= 0) return { fits: true, cap: null };
      if (lv[0] === 1) {
        // Names give exactly as much as is missing, so they keep all the room there is.
        const widest = Math.max(0, ...[...table.querySelectorAll<HTMLElement>("td.name .namebox")].map((n) => n.offsetWidth));
        const trial = Math.floor(widest - missing) - 1;
        const least = Math.max(atLeast, lv[3] === 1 ? PowerMeasureCard.MIN_NAME_SNUG_PX : PowerMeasureCard.MIN_NAME_PX);
        if (trial >= least) {
          apply(flags, trial);
          if (over() <= 0) return { fits: true, cap: trial };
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

  private _openTip(e: Event, owner: string, source: TipLines, caution: boolean, pinned: boolean, above: boolean): void {
    const button = e.currentTarget as HTMLElement;
    const panel = this.renderRoot.querySelector(".result") as HTMLElement | null;
    if (!panel) return;
    const lines = typeof source === "function" ? source(button) : source;
    if (lines.length === 0) return; // nothing to say that is not already on screen
    const b = button.getBoundingClientRect();
    const p = panel.getBoundingClientRect();
    // Rectangles are in screen pixels; on a zoomed or scaled dashboard those are not the pixels CSS positions in.
    const k = panel.offsetWidth > 0 && p.width > 0 ? p.width / panel.offsetWidth : 1;
    const width = p.width / k;
    const maxWidth = Math.max(160, Math.min(320, width - 16));
    const fromLeft = (b.left - p.left) / k - 8;
    // Near the right edge it opens leftward from the icon, so it stays beside what it describes.
    const leftward = fromLeft + maxWidth > width - 8;
    this._tip = {
      owner,
      left: leftward ? null : Math.max(8, fromLeft),
      right: leftward ? Math.max(8, (p.right - b.right) / k - 8) : null,
      top: above ? null : (b.bottom - p.top) / k + 6,
      bottom: above ? (p.bottom - b.top) / k + 6 : null,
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
  private _info(owner: string, lines: TipLines, caution: boolean, above = false, cls = "info"): TemplateResult {
    return this._hint(owner, lines, caution, iconInfo, cls, above, Array.isArray(lines) ? undefined : "More");
  }

  /**
   * A small button whose hover / focus / tap shows `lines` in the shared tooltip: the (i), and in tight spaces
   * the dot that stands for a series or the pill that stands for a range.
   */
  private _hint(owner: string, lines: TipLines, caution: boolean, content: TemplateResult, cls: string, above = false, label?: string, guard?: (el: HTMLElement) => boolean): TemplateResult {
    return html`<button
      type="button"
      class="${cls} ${caution ? "caution" : ""}"
      aria-label=${label ?? (Array.isArray(lines) ? lines.join(" ") : "More")}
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
        ...(t.left !== null ? { left: `${t.left}px` } : { right: `${t.right}px` }),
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

    const compact = cfg.compact;
    // Compact: the toolbar stays up while the card is in use (tapped, something selected, zoomed, times open).
    const inUse = this._engaged || this._selections.length > 0 || zoomedIn || this._showTimes || this._addArmed;
    const toolbar = html`<div class="toolbar">
            ${zoomedIn
              ? html`<button
                  type="button"
                  class="icon plain"
                  aria-label="Zoom out"
                  title="Zoom out one step. Double-click: everything."
                  @click=${() => this._zoomBack()}
                >${iconZoomOut}</button>`
              : nothing}
            <div class="seg" role="group" aria-label="Chart interaction mode">
              <button
                type="button"
                class="icon"
                aria-pressed=${this._mode === "zoom"}
                aria-label="Zoom"
                title="Zoom: drag. Click: back out. Right-drag measures."
                @click=${() => (this._mode = "zoom")}
              >${iconZoomIn}</button>
              <button
                type="button"
                class="icon"
                aria-pressed=${this._mode === "measure"}
                aria-label="Measure"
                title="Measure: drag. Ctrl + drag adds a range. Right-drag zooms."
                @click=${() => (this._mode = "measure")}
              >${iconMeasure}</button>
            </div>
            <button
              type="button"
              class="icon plain"
              aria-pressed=${this._showTimes}
              aria-label="Enter times"
              title="Type the times"
              @click=${() => (this._showTimes = !this._showTimes)}
            >${iconClock}</button>
          </div>`;

    return html`
      <ha-card
        class=${compact ? `compact${inUse ? " on" : ""}` : ""}
        style=${compact ? `--pm-chart-h:${this._chartHeight(cfg) ?? COMPACT_CHART_HEIGHT}px` : ""}
        @keydown=${(e: KeyboardEvent) => this._onKeyDown(e)}
        @pointerdown=${(e: PointerEvent) => {
          if (compact && e.pointerType !== "mouse") this._engaged = true;
        }}
      >
        ${compact
          ? toolbar
          : html`<div class="head">
              <div>
                <div class="title">${title}</div>
                ${now ? html`<div class="now">${now}</div>` : nothing}
              </div>
              ${toolbar}
            </div>`}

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
    // Compact with a fixed height: the result is one line where the time labels are, so nothing below the card moves.
    const strip = cfg.fixedHeight ? this._renderStrip(cfg) : nothing;
    return html`
      ${empty ? html`<div class="state empty" role="status">No history in this period.</div>` : nothing}
      <div class="chartwrap">
        ${cfg.compact && cfg.title ? html`<div class="ctitle">${cfg.title}</div>` : nothing}
        <ha-power-measure-chart
          .fixedHeight=${this._chartHeight(cfg)}
          .timeLabels=${strip === nothing}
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
        ${strip}
      </div>
      ${cfg.fixedHeight ? nothing : this._renderResult(cfg)}
      ${this._showTimes ? this._renderManual() : nothing}
      ${cfg.debug ? this._renderDebug() : nothing}
    `;
  }

  /** "10:00 - 11:00 AM" for one range, "3 ranges" for several. */
  private _rangesLabel(sels: readonly TimeRange[]): string {
    if (sels.length === 1) return formatRangeLabel(sels[0]!.startMs, sels[0]!.endMs, this._tz, this._lang);
    return `${sels.length} ranges`;
  }

  private _head(sels: readonly TimeRange[], info: TemplateResult | typeof nothing, duration?: string): TemplateResult {
    const one = sels.length === 1 ? sels[0]! : null;
    // One range: the times in full, and short for when the head is short of room (the dates then move to a hover).
    const range = one
      ? html`<span class="r-f">${this._rangeTitle(one)}</span><span class="r-s" title=${sameDay(one.startMs, one.endMs, this._tz) ? nothing : this._rangeTitle(one)}>${formatRangeShort(one.startMs, one.endMs, this._tz, this._lang)}</span>`
      : html`${this._rangesLabel(sels)}`;
    return html`
      <div class="row1">
        <span class="left">
          <span class="range">${range}</span>
          ${duration ? html`<span class="dur">${duration}</span>` : nothing}
          ${info}
        </span>
        <span class="actions">
          ${sels.length > 1
            ? html`<span class="seg small" role="group" aria-label="Several ranges">
                <button type="button" aria-pressed=${this._combine === "total"} @click=${() => (this._combine = "total")}>Add up</button>
                <button type="button" aria-pressed=${this._combine === "compare"} @click=${() => (this._combine = "compare")}>Compare</button>
              </span>`
            : nothing}
          <button
            type="button"
            class="icon plain add"
            aria-pressed=${this._addArmed}
            aria-label="Add a range"
            title="Add a range (or Ctrl + drag)"
            @click=${() => (this._addArmed = !this._addArmed)}
          >${iconPlus}</button>
          <button type="button" class="plain clear" aria-label="Clear" @click=${() => this._clear()}><span class="c-f">Clear</span><span class="c-s">${iconClose}</span></button>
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

  /**
   * What the (i) says about one result: only what the screen does not already show. The source when it is not the
   * plain recorder history, the extremes, the cost working, the doubts. Never the times (the head and the bands have
   * them) and never each range's figure (Compare has those).
   */
  private _notesFor(r: QuantityResult, costLines: readonly string[] = []): string[] {
    const lines: string[] = [];
    const sources = r.parts ? r.parts.map((p) => p.source) : [r.source];
    if (sources.some((s) => s !== "raw")) lines.push(`Source: ${sourceLabel(r)}${r.quality === "estimated" ? " (estimated)" : ""}.`);
    lines.push(...this._extremeLines(r));
    lines.push(...costLines);
    lines.push(...r.warnings);
    return lines;
  }

  /** Each range's own figure, for the one-line result (it has no Compare view). The numbered tabs on the chart say which is which. */
  private _partLines(r: QuantityResult): string[] {
    return (r.parts ?? []).map((p, i) => `Range ${i + 1}: ${this._partText(p)}`);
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
    const filled = r.durationSeconds > 0 && r.filledSeconds / r.durationSeconds >= NEGLIGIBLE_FILLED_FRACTION;
    return r.quality !== "complete" || r.source !== "raw" || filled ? "~ " : "";
  }

  // --- compact mode with a fixed height: the result as one line -------------------

  /** Each selected range with its length, for the (i) of the one-line result (the line itself may not have room for them). */
  private _whenLines(sels: readonly TimeRange[]): string[] {
    const one = (r: TimeRange): string => `${this._rangeTitle(r)}, ${formatDuration((r.endMs - r.startMs) / 1000)}`;
    if (sels.length === 1) return [one(sels[0]!)];
    return sels.map((r, i) => `Range ${i + 1}: ${one(r)}`);
  }

  /**
   * Compact mode with `fixed_height`: the whole result on one line over the time axis (the time labels give way to
   * it), so selecting never changes the card's height. One series: its figures. Several: a dot and a figure per series, each a
   * button whose tooltip has the name, the average, the cost and the notes. See `_fitStrip` for narrow cards.
   */
  private _renderStrip(cfg: ResolvedConfig): TemplateResult | typeof nothing {
    const m = this._measure;
    const sels = this._selections;
    if (m.kind === "idle" || sels.length === 0) return nothing;
    const duration = formatDuration(sels.reduce((t, r) => t + (r.endMs - r.startMs), 0) / 1000);
    let body: TemplateResult;
    let info: TemplateResult | typeof nothing = nothing;
    if (m.kind === "loading") {
      body = html`<span class="m muted">Calculating...</span>`;
    } else {
      // The (i) has the times only once the line has dropped them; with nothing else to say it is not shown at all.
      const timesGone = (el: HTMLElement): boolean => el.closest(".line")?.classList.contains("f1") ?? false;
      const one = m.results.length === 1 ? this._stripSingle(cfg, m.results[0]!) : null;
      body = one ? one.body : this._stripChips(cfg, m.results);
      const notes = one?.lines ?? [];
      info = this._info("single", (el) => [...(timesGone(el) ? this._whenLines(sels) : []), ...notes], one?.caution ?? false, true, notes.length > 0 ? "info" : "info iw");
    }
    return html`
      <div class="result strip" role="status" aria-live="polite">
        <div class="line" data-fit="0">
          <span class="when"><span class="range p1">${this._rangesLabel(sels)}</span><span class="dur p3">${duration}</span></span>
          ${body}${info}
          <span class="actions">
            <button
              type="button"
              class="icon plain add"
              aria-pressed=${this._addArmed}
              aria-label="Add a range"
              title="Add a range (or Ctrl + drag)"
              @click=${() => (this._addArmed = !this._addArmed)}
            >${iconPlus}</button>
            <button type="button" class="icon plain x" aria-label="Clear" @click=${() => this._clear()}>${iconClose}</button>
          </span>
        </div>
        ${this._renderTip()}
      </div>`;
  }

  /** One series on the one-line result: its figures side by side, and what its (i) says. */
  private _stripSingle(cfg: ResolvedConfig, res: SeriesResult): { body: TemplateResult; lines: string[]; caution: boolean } {
    if (res.error !== null || res.outcome === null) {
      return { body: html`<span class="m muted">Error</span>`, lines: [res.error ?? "Something went wrong."], caution: true };
    }
    const r = res.outcome.best;
    const unit = r.info;
    const isLevel = unit.kind === "level";
    if (r.quality === "unavailable" || r.averageValue === null || (!isLevel && r.signedQty === null)) {
      return {
        body: html`<span class="m main">No data</span>`,
        lines: r.warnings.length > 0 ? r.warnings : ["No trustworthy estimate for this range."],
        caution: true,
      };
    }
    const lang = this._lang;
    const approx = this._approx(r);
    const isConsumption = isLevel || r.consumptionQty !== null;
    const useCost = res.rt.spec.cost && unit.isEnergy;
    const priced = cfg.tou !== null || cfg.rate?.ok === true;
    const costInfo = useCost && isConsumption ? this._costOf(cfg, r) : null;
    const lines = [...this._notesFor(r, costInfo?.lines ?? []), ...this._partLines(r)];
    if (r.quality === "partial") {
      lines.push(`Known for ${formatDuration(r.coveredSeconds + r.filledSeconds)} of ${formatDuration(r.durationSeconds)}.`);
    }
    if (useCost && cfg.rate?.ok === false) lines.push(`Cost not shown: ${cfg.rate.reason}.`);
    if (useCost && priced && !isConsumption) lines.push("Cost not shown: readings include negative values, so this is a net amount, not consumption.");
    const lbl = (text: string): TemplateResult => html` <span class="lbl">${text}</span>`;
    let body: TemplateResult;
    if (isLevel) {
      const u = unit.unit;
      body = html`<span class="m main">${approx}${formatValue(r.averageValue, u, lang)}${lbl("avg")}</span>
        ${r.minValue !== null ? html`<span class="m p4">${formatValue(r.minValue, u, lang)}${lbl("low")}</span>` : nothing}
        ${r.maxValue !== null ? html`<span class="m p4">${formatValue(r.maxValue, u, lang)}${lbl("high")}</span>` : nothing}
        ${!r.parts && r.firstValue !== null && r.lastValue !== null
          ? html`<span class="m p4">${this._signed(r.lastValue - r.firstValue, u)}</span>`
          : nothing}`;
    } else {
      const qty = (r.consumptionQty ?? r.signedQty) as number;
      body = html`<span class="m main">${approx}${formatQty(qty, unit.qtyUnit ?? "", lang)}${isConsumption ? nothing : html` <span class="tag">net</span>`}</span>
        <span class="m p2">${formatAverage(unit, r.averageValue, lang)}${lbl("avg")}</span>
        ${costInfo !== null ? html`<span class="m">${approx}${formatCost(costInfo.amount, cfg.currency, lang)}</span>` : nothing}`;
    }
    return { body, lines, caution: !r.reliable };
  }

  /** Several series on the one-line result: a dot, the name (while there is room) and the main figure of each. */
  private _stripChips(cfg: ResolvedConfig, results: SeriesResult[]): TemplateResult {
    const lang = this._lang;
    const { showCost, uniformUnit } = this._multiHeads(cfg, results);
    const chips = results.map((res, i) => {
      const name = res.rt.name;
      const r = res.outcome?.best;
      const cells = this._cells(cfg, res, r, showCost);
      const notes = this._rowNotes(cfg, res, showCost);
      const dot = this._seriesDot(res);
      const nm = html`<span class="nm">${name}</span>`;
      // The tooltip of a figure says only what the line does not: the name once it is cut or a dot, and so on.
      const gone = (el: HTMLElement, q: string): boolean => {
        const x = el.querySelector<HTMLElement>(q);
        return !x || x.offsetParent === null;
      };
      const nameLine = (el: HTMLElement): string[] => {
        const x = el.querySelector<HTMLElement>(".nm");
        return !x || x.offsetParent === null || x.scrollWidth > x.clientWidth ? [name] : [];
      };
      if (!cells.ok || !r) {
        const rest = notes?.lines ?? [];
        return this._hint(`row${i}`, (el) => [...nameLine(el), ...rest], true, html`${dot}${nm}<span class="v muted">${cells.ok ? "-" : cells.label}</span>`, "chip", true, [name, ...rest].join(". "));
      }
      const approx = this._approx(r);
      const lines: string[] = [];
      let exact = "";
      let figure: TemplateResult;
      if (cells.isLevel) {
        figure = html`<span class="v">${cells.average}</span>`;
      } else {
        const qty = (r.consumptionQty ?? r.signedQty) as number;
        const unit = r.info.qtyUnit ?? "";
        const full = `${approx}${formatQty(qty, unit, lang)}`;
        // The brief form drops the unit when the line ends with it once for everything.
        const brief = `${approx}${formatQtyBrief(qty, lang)}${uniformUnit === null && unit !== "" ? ` ${unit}` : ""}`;
        figure = html`<span class="v"><span class="n">${full}</span><span class="n-b">${brief}</span></span>`;
        exact = `${r.info.qtyLabel} ${full}${r.consumptionQty === null ? " (net)" : ""}`;
        lines.push(`${averageLabel(r.info)} ${cells.average}`);
      }
      const hasCost = !cells.isLevel && cells.cost !== "-";
      lines.push(...(notes?.lines ?? []), ...this._partLines(r));
      const cost = hasCost ? html`<span class="v c p4">${cells.cost}</span>` : nothing;
      const tip = (el: HTMLElement): string[] => [
        ...nameLine(el),
        ...(exact && gone(el, ".n") ? [exact] : []), // only while the line shows fewer digits
        ...(hasCost && gone(el, ".c") ? [`Est. cost ${cells.cost}`] : []),
        ...lines,
      ];
      return this._hint(`row${i}`, tip, notes?.caution ?? false, html`${dot}${nm}${figure}${cost}`, "chip", true, [name, ...lines].join(". "));
    });
    // When the figures drop their unit it stands once after them; before them if the last figure is followed by
    // a cost (after a cost it would read as the cost's unit).
    const unitOnce = uniformUnit !== null ? html`<span class="u4">${uniformUnit}</span>` : nothing;
    const costLast = showCost && results.some((x) => x.rt.spec.cost);
    return html`${costLast ? unitOnce : nothing}<span class="chips">${chips}</span>${costLast ? nothing : unitOnce}`;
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
    const notes = this._notesFor(r, costInfo?.lines ?? []);
    const icon = notes.length > 0 ? this._info("single", notes, !r.reliable, true) : nothing;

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
    const lines = remarkable ? this._notesFor(r!, cells.costLines) : [];
    return lines.length > 0 ? { lines, caution: !r!.reliable } : null;
  }

  private _seriesDot(res: SeriesResult): TemplateResult {
    return html`<span class="dot" style=${styleMap({ background: res.rt.spec.color })}></span>`;
  }

  /** Is the text beside this dot or pill cut short, or hidden? Only then has its tooltip something to add. */
  private _nameCut(el: HTMLElement): boolean {
    const nm = [...(el.closest(".namebox")?.querySelectorAll<HTMLElement>(".nm") ?? [])].find((n) => n.offsetParent !== null);
    return !nm || nm.scrollWidth > nm.clientWidth;
  }

  /** A text that may be cut short with "...": hovering it shows the whole text, but only while it is cut. */
  private readonly _titleWhenCut = (e: Event, full: string): void => {
    const el = e.currentTarget as HTMLElement;
    if (el.scrollWidth > el.clientWidth) el.title = full;
    else el.removeAttribute("title");
  };

  /**
   * The first cell of a series row: the dot, the name (cut short with "..." when the table is tight, or hidden at the
   * smallest steps), and an (i) when there are notes. The dot is the button: when the name is not fully shown, hover,
   * focus or a tap on it shows the whole name and the notes.
   */
  private _seriesCell(res: SeriesResult, i: number, notes: { lines: string[]; caution: boolean } | null): TemplateResult {
    const name = res.rt.name;
    const content = html`${this._seriesDot(res)}<span class="sr-only">${name}</span>`;
    // The dot names its series while the name is cut or hidden, and carries the notes while the (i) is hidden too.
    const tip = (el: HTMLElement): string[] => {
      if (!this._nameCut(el)) return [];
      return el.closest("table")?.classList.contains("fp") ? [name, ...(notes?.lines ?? [])] : [name];
    };
    return html`<td class="name"><div class="namebox">${this._hint(`row${i}`, tip, notes?.caution ?? false, content, "dotbtn", false, name)}<span class="nm" @pointerenter=${(e: Event) => this._titleWhenCut(e, name)}>${name}</span>${notes ? this._info(`row${i}`, notes.lines, notes.caution) : nothing}</div></td>`;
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
    // Hovering a head spells it out only while it is abbreviated: "Energy" over "Energy" says nothing.
    const hint = (e: Event): void => {
      const th = e.currentTarget as HTMLElement;
      const shown = [...th.children].find((c) => (c as HTMLElement).offsetParent !== null)?.textContent;
      if (shown !== full) th.title = full;
      else th.removeAttribute("title");
    };
    return html`<th class=${cls} @pointerenter=${hint}><span class="h-f">${full}</span><span class="h-s">${short}</span><span class="h-t">${tiny}</span></th>`;
  }

  private _avgHead(full: string, cls = "num"): TemplateResult {
    return this._th(full, cls, full.replace(/^Average/, "Avg"), "Avg");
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
    // The pill's tooltip has only what the head no longer shows: the times once they are short without their dates
    // or gone, the length once it is dropped. ("All" has nothing to add: the panel's head has the total length.)
    const tip = (el: HTMLElement): string[] => {
      const f = el.closest("table")?.classList;
      if (g.all || !f) return [];
      return [...(f.contains("fq") || (f.contains("fr") && g.dated) ? [g.text] : []), ...(f.contains("fd") ? [g.dur] : [])];
    };
    const pill = this._hint(`grp${g.pill}`, tip, false, html`${g.pill}`, cls, false, g.all ? "All ranges" : `${g.text}, ${g.dur}`);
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
          return { pill: String(j + 1), all: false, text: full, short: formatRangeShort(r.startMs, r.endMs, this._tz, this._lang), dur, dated: !sameDay(r.startMs, r.endMs, this._tz), pick: (res) => res.outcome?.best.parts?.[j] };
        })
      : [{ pill: "All", all: true, text: "", short: "", dur: duration, dated: false, pick: (res) => res.outcome?.best }];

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
        ${this._head(sel, nothing, duration)}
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
      // The pill gives the times back only while they are cut, hidden, or short without their dates (the length has its own column).
      const dated = !sameDay(range.startMs, range.endMs, this._tz);
      const tip = (el: HTMLElement): string[] => (this._nameCut(el) || (dated && el.closest("table")?.classList.contains("fr")) ? [full] : []);
      const pill = this._hint(`rng${j}`, tip, false, html`${j + 1}`, "badge", false, `${full}, ${dur}`);
      const name = html`<td class="name"><div class="namebox">${pill}<span class="nm nm-f" @pointerenter=${(e: Event) => this._titleWhenCut(e, full)}>${full}</span><span class="nm nm-s">${short}</span></div></td>`;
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
        ${this._head(sel, this._notesFor(best).length > 0 ? this._info("single", this._notesFor(best), !best.reliable, true) : nothing, duration)}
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

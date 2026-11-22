# Data semantics

The exact rules the card follows. Code: `src/math`, `src/data`. Tests: `tests/math`, `tests/data`.

## Units and time

- Inside the app: **UTC epoch milliseconds** and each series' **canonical unit**: watts for any power sensor
  (so a W and a kW series share an axis), and the sensor's own unit for everything else (`L/min`, `degC`, `kWh`).
  Display times use the browser zone, or HA's server zone when the user's profile says so
  (`hass.locale.time_zone === "server"`).
- What a series IS decides what "measure" means: a **rate**, a **level** or a **counter** (next section).
  An entity whose current state is not numeric (and not `unknown` / `unavailable`) is reported as "not a
  numeric sensor" and skipped.
- Wire formats are normalized in `src/data/normalize.ts` only. History `lu`/`lc` are epoch **seconds**;
  statistics `start`/`end` are epoch **milliseconds**. `normalizeEpochMs` treats values below 1e11 as
  seconds, so a mix-up cannot silently scale energy by 1000. If `lu` is absent HA sends `lc` (they are
  equal in that case); the non-compact `last_updated` ISO form is also accepted.
- Energy: `kWh = sum(watts x milliseconds) / 3,600,000,000`. Other rates divide by their own factor (see below).
- Elapsed time is always computed from UTC instants, never from clock labels, so a DST fall-back hour
  counts as the extra real hour it is.

## Kinds of series (v0.6)

`classifySeries` (`src/math/units.ts`) decides how a series is measured. Precedence: the `kind:` in the config,
then the entity's `state_class` (`total` / `total_increasing` is a counter), then the unit, otherwise a level.

| kind | typical sensor | what "measure" gives |
| --- | --- | --- |
| **rate** | power (W, kW, MW); a flow (L/min, L/h, m3/h, gal/min, kg/h ...) | the integral over time: energy in kWh, or a volume / mass; the average and the peak |
| **level** | temperature, humidity, %, V, A, ppm, hPa, speed | the time-weighted average, lowest, highest, and the change from start to end. No total. |
| **counter** | a kWh meter, a water meter, a "today" utility meter | the increase over the range, reset-aware |

- Rate units recognised automatically: W / kW / MW (held in watts, integral in kWh, priceable) and a volume or
  mass per second / minute / hour / day (`L mL m3 ft3 gal kg g` over `s min h d`). Other `x/time` units (a wind
  speed in km/h, a rain rate in mm/h) are levels unless you set `kind: rate`, which integrates them to the
  numerator (km, mm). `kind: rate` on a unit that is not a quantity per time is refused with a message.
- A level is the same sample-and-hold integration as a rate, divided by the time it covers (so it is a
  **time-weighted** mean, not a mean of readings). The lowest / highest are of the readings in force during the
  range (from statistics bins: their own min / max). It has no total, so no cost, and negative values are
  normal (no "net" warning).
- Wh and MWh counters are converted to kWh. Any other counter keeps its own unit.

### Counters

`src/math/counter.ts`. The readings are unwrapped into one cumulative function C(t); the increase over
`[A, B)` is `C(B) - C(A)`.

- Between two readings C rises in a straight line: the increase is **spread evenly** over the interval. This
  includes the interval that crosses the end of the range (the first reading at or after B is used).
- After the last reading C holds (HA writes a row only when the value changes).
- A **decrease** is a reset when the entity's `state_class` is `total_increasing` (HA's own rule) or is `total`
  **with a `last_reset` attribute** (HA's `utility_meter` sensors, which restart daily or monthly): the new value
  counts as the increase since the reset. For a `total` without `last_reset` a decrease is a real negative
  change and is flagged ("net change, not a total"). The (i) says how many resets were handled. A reset
  loses the accrual of the interval that ended at it (the counter itself no longer holds it).
- A stretch of `unavailable` **between two readings** is bridged by the same straight line and reported as
  filled; unknown time at the start or end of the range stays unknown ("partial"), never zero. The 20%
  bridged-time rule marks the result rough exactly as for rates.
- Counters are measured from recorder history only (statistics sums are not used), so a counter range older
  than the recorder's raw retention (10 days by default) is "no data".
- The "average" of a counter is its mean rate: watts for an energy counter (so it reads like a power
  sensor), otherwise the unit per hour.
- Time-of-use splits an energy counter by evaluating C at each tier boundary.

### Axes

Series are drawn on at most **two value axes**, one per distinct canonical unit (the first unit seen on the
left, the second on the right). A third unit is reported as a problem and skipped. A rate axis starts at zero;
a level or counter axis fits its own range (never padded into negative values when all values are
non-negative). Counters are drawn as their raw running value.

## Raw history (source `raw`)

Sample-and-hold, left-continuous, over the half-open range `[A, B)`:

- A state is valid from its own timestamp until the next state of any kind. The last state holds until B.
- The state in force at A (the anchor) applies from A. The fetch uses `include_start_time_state` so HA
  returns that state stamped at the window start.
- A state that is not numeric (`unknown`, `unavailable`, empty, `NaN`, `0x10`, ...) ends coverage at its
  timestamp. It is **missing**, not zero. The string `"0"` and number `0` are real zero readings.
- Nothing is invented before the earliest known state. No universal staleness timeout is applied: an
  unchanged value stays valid.
- Duplicate timestamps: the last one in the input wins. Input is sorted first.
- `[A,B)` and `[B,C)` add up exactly to `[A,C)`; B is never counted twice.
- No trapezoidal interpolation: the drawn line style never changes the math.

Limitation: if the sensor is a true "minute average", holding each value for the following interval is an
approximation with a slight time shift. This is an estimate of consumption, not a meter reading.

## Statistics (sources `statistics_5minute`, `statistics_hour`)

HA stores the time-weighted **mean** per bin for `state_class: measurement` sensors.

- Each bin contributes `mean x overlap(bin, [A,B))`. A bin only partly inside the range assumes its mean
  applies uniformly to the selected part: flagged "Selection edges fall inside a statistics bin".
- A missing bin or a null mean is uncovered time. Only `mean` is used, never min/max/sum.
- Overlapping (corrupt) bins are not double counted.
- Limitation: HA does not say how many samples fed a bin, so a partly populated bin counts as covered.

## Source choice

Implemented in `measureRange` and `pickBestResult`. Raw is tried first and stops there if it covers the
whole range. Then 5-minute statistics. Hourly statistics are queried only if neither produced any usable
data. Selection among results: among those that represent the whole range, a reliable one beats an unreliable
one, then the finer source wins; otherwise the greatest coverage (ties to the finer source). A raw result
that is mostly interpolated does not stop the search: 5-minute statistics are tried too. It never looks at the kWh values. Raw and statistics are never mixed inside one result, so
nothing is counted twice. See DECISIONS.md D3 for why hourly is last.

## Quality and coverage

| quality | meaning |
| --- | --- |
| `complete` | raw states cover the whole range |
| `estimated` | statistics bins cover the whole range |
| `partial` | the START or END of the range has no data (it cannot be bridged); energy and average power cover the known part only |
| `unavailable` | no data at all; shown as "No data", never as 0 kWh |

`coveredSeconds` is time with a real reading. `filledSeconds` is time bridged by interpolation (see "Gaps and
the reliable flag" below). `coverageRatio` is (known + bridged) over the range; "full" means nothing is left
unknown. Average power is energy over the known + bridged time. All gaps, filled or not, are listed in the
`debug` drawer.

## Sign and cost

- `consumptionQty` exists only if every covered reading is >= 0 (and, for a counter, none went down). With
  any negative reading the card shows the **net signed amount**, labelled as such, and no cost.
- Flat cost = `consumptionQty x cost_per_kwh`. No rate configured: no cost. Invalid rate (negative,
  non-number): no cost and a reason on screen.
- Cost applies to **energy only**: a power sensor (rate) or a kWh counter. Volume, temperature and the rest
  never get a cost, even with `cost: true`.
- With a `tou:` schedule the cost is the sum over tiers (see "Time-of-use cost"). `tou` and `cost_per_kwh`
  cannot be configured together.

## Truth table

`tests/math/truth-table.test.ts` encodes the original brief's reference values (2,400 W x 45 min = 1.8 kWh; 600 W
x 10 min then 2,400 W x 40 min = 1.7 kWh; a 5-minute bin of 1,200 W = 0.1 kWh; half bin = 0.05 kWh; 1.8 kWh
x $0.15 = $0.27; gap and late-start coverage cases; hourly 1.5 kW = 1.5 kWh), all within 1e-9.

## Several ranges (v0.4)

Any number of disjoint ranges can be selected. They are sorted and **merged when they overlap or touch**
(`mergeRanges`), so no instant is ever counted twice. Each range of a series is measured on its own with its
own source choice, then added up (`combineResults`):

- a total (energy, volume, increase) is the sum; the average is the time-weighted mean over the time the
  figure represents; extremes are over all ranges; a level has no total;
- a range that could not be loaded or has no data counts as **unknown time**, never zero: the total becomes
  `partial` and the (i) turns to caution;
- cost-eligibility needs every range to have no reading going the wrong way; the source shown is the coarsest
  one used, with every source listed;
- the (i) lists every range with its own value.

Ranges are added **within a series only**; different series are never added together (see below).

## Time-of-use cost (v0.5)

`tou:` describes tiers (each with an all-in `rate`) and periods (days, months, `from` / `to` wall-clock times
in HA's time zone). `src/math/tou.ts` cuts a range into spans, one tier each (`splitByTier`), then splits the
energy: known segments and bridged ramps are clipped to each span (a ramp across a boundary is split along its
line), and an energy counter is evaluated at each boundary. Cost = sum over tiers of energy x tier rate.

- The first matching period wins; unmatched time is the default tier; a holiday date is the holiday tier all
  day; a period that wraps midnight is split at midnight (each half applies to its own day's weekday).
- Daylight saving: the windows stay at their wall-clock times. A step that would cross a DST change is cut at
  the change instant (found by bisection), so a 23 or 25 hour day tiles exactly.
- Unknown (unbridged) time is in no tier: nothing is invented. The tiers add up to the total energy.
- Not included: fixed monthly charges, demand charges, anything you do not put into the rates.

## Several series

Each configured series is measured independently over the same range, with its own source choice, coverage
and quality (one series can be raw/complete while another is estimated or partial). The panel lists them
side by side and notes any series that is not a clean complete result. There is deliberately **no total**:
solar input, grid draw, inverter output and similar channels overlap, so adding them double counts.

Display-only options never touch this: `display_average_minutes` averages the points that are DRAWN, and
the graph's line style does not change the math. A series whose entity is missing or reports another unit is
listed as a problem and skipped; the rest still load and measure.

## Gaps and the reliable flag (v0.3)

A hole in the MIDDLE of the range is bridged by linear interpolation between the reading just before it and
the one just after it. The bridged stretch contributes the average of those two levels. This applies to a raw
`unavailable` blip and to a missing or null statistics bin alike.

- A hole at the START or END has only one neighbour. It is not filled; that time stays unknown and the
  result is `partial` ("Incomplete history: N% covered").
- A range with no readings at all is `unavailable`. Nothing is interpolated from nothing.
- Pass/fail: the result is **reliable** when every hole was bridgeable and the bridged part is at most 20% of the
  selected duration (`MAX_FILLED_FRACTION` in `src/data/coverage.ts`). Otherwise `reliable` is false and the
  (i) icon turns orange with "treat this as a rough estimate". The number is still shown.
- The numbers: `filledSeconds`, `unfilledSeconds`, `reliable` on every result, and the bridged intervals in the
  `debug` drawer. A result with bridged time is shown with a "~" in front of the energy.
- This is a rough-estimate tool, not science. The 20% limit is a simple, visible rule, not a tuned one.

## What the chart draws

The lines are drawn as the HELD value, averaged over each time bucket (1 minute by default, or
`display_average_minutes`). A sensor that only reports on change keeps its last value until the next report, so
long stretches stay flat instead of sloping between sparse points. A stretch with no readings at all is a gap in
the line, drawn as a faint dashed bridge when it sits between two known points. This is display only and never
feeds the energy math.

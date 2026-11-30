# HA Power Measure

A Home Assistant dashboard card for one question: **"what happened over this stretch of time?"**

Draw one or several sensors on a history graph, drag across it, and get the answer for exactly that span, per
sensor: **kWh and estimated cost** for power, **liters** for a flow, **average / lowest / highest** for a
temperature, **the increase** of a running total such as a kWh meter. Select several stretches at once and
get the total. It is a plain custom card: one JavaScript file, read-only, no backend, no changes to Home
Assistant or the recorder. It can replace an apexcharts-card graph (see
[docs/MIGRATING-FROM-APEXCHARTS.md](docs/MIGRATING-FROM-APEXCHARTS.md)).

![Four series, measured over one interval](docs/screenshots/05-multi-series-measured.png)

All screenshots and the demo use **synthetic** data, not real sensors.

**Picking this up? Read [HANDOFF.md](HANDOFF.md) first** (state, architecture, rules, open items). To deploy to
Dan's Home Assistant: [docs/DEPLOY.md](docs/DEPLOY.md). What changed when: [CHANGELOG.md](CHANGELOG.md).

## Status

| What | State |
| --- | --- |
| Math engine, data layer, chart, card | Built. 286 unit tests and 147 browser tests pass. |
| Local demo against a simulated HA | Works (`npm run dev`). |
| Single-sensor card on the real HA | Running. A 3 AM measurement matched an independent integration of the recorder database to within the edges of the drag. See [docs/VALIDATION.md](docs/VALIDATION.md). |
| Multi-series card (0.2) | Reported working on the real HA dashboard. |
| Everything since 0.3: gap interpolation, (i) notes, measure default, right-drag zoom, several ranges, time-of-use cost, levels / flows / counters, two axes | Tested in the demo against independent calculations. **Not yet checked on the real HA beyond loading.** |
| Compact mode (0.8) | Tested in the demo. Running on Dan's Essential dashboard tile since 2026-11-22 (the fixed-height form of 0.8.0 was seen there; the expanding default of 0.8.1 not yet). |
| Browser Mod popup replacement | Documented only, **not tested**. See [docs/BROWSER-MOD.md](docs/BROWSER-MOD.md). |

## Install and add the card

1. Install the two files and register the loader once ([docs/INSTALL-HA.md](docs/INSTALL-HA.md)).
2. Add the card. One sensor:

```yaml
type: custom:ha-power-measure-card
entity: sensor.REPLACE_WITH_YOUR_SENSOR
hours: 24                       # optional, 1-168, default 24
cost_per_kwh: 0.15              # optional, power / energy only; omit to hide cost
```

Or several sensors on one chart, each measured separately and never summed:

```yaml
type: custom:ha-power-measure-card
title: Energy Balance - AC & Solar
hours: 24
refresh_minutes: 1
series:                          # 1 to 8 entries
  - entity: sensor.solar_input
    name: Solar Input            # optional (default: the entity's name)
    color: '#f59e0b'             # optional (default: a built-in palette)
  - entity: sensor.grid_use
    name: Grid Use
    cost: true                   # show a cost for this series (default false)
  - entity: sensor.room_temperature      # a different unit: drawn on a second, right-hand axis
  - entity: sensor.grid_energy_total
    kind: counter                # optional; normally decided for you (see "Kinds of sensor")
```

### Options

| Option | Default | What it does |
| --- | --- | --- |
| `entity` or `series` | required | One entity, or a list of 1-8 `{ entity, name, color, cost, kind }` |
| `title` | the entity's name | Card title |
| `hours` | `24` | History window, 1-168 hours. Up to 48 h the raw history is loaded once; beyond that it draws from 5-minute statistics and fetches raw per selection |
| `cost_per_kwh` | none | One flat rate. Cannot be combined with `tou` |
| `tou` | none | Time-of-use schedule (below). Cannot be combined with `cost_per_kwh` |
| `currency` | `USD` | Currency code for cost |
| `default_mode` | `measure` | `measure` or `zoom`: what the main mouse button does (the other button does the other one) |
| `refresh_minutes` | `5` | Slides the window forward on a timer, but never under a selection or a zoom, and never while the tab is hidden. `0` = off |
| `display_average_minutes` | `1` | Smooths only what is DRAWN (the numbers never change) |
| `stroke_width` | `2` | Line width |
| `compact` | `false` | A plain graph until it is touched; a selection opens the result under it (see "Compact mode") |
| `fixed_height` | `false` | With `compact`: never grow. The result is one line over the time axis instead of the panel |
| `height` | `270` (`210` on a narrow card), `168` when compact | Chart height in pixels, 120-600 |
| `debug` | `false` | Shows a drawer with the version, the exact UTC selection, the source, and the gaps. Use it to cross-check |
| series `kind` | `auto` | `auto`, `rate`, `level` or `counter` |
| series `cost` | `false` (`true` for the single `entity` form) | Show a cost for this series (energy only) |

## Drag to measure

The card opens in **Measure**. Drag across the plot: the band stays and a result panel appears (nothing is
shown until you select something). The mouse buttons do different things:

| Gesture | What it does |
| --- | --- |
| Left-drag | Measure a range (replaces the current selection) |
| Ctrl / Cmd / Shift + left-drag | **Add** another range; the result is the total over all ranges |
| Right-drag | Zoom in (the context menu is suppressed over the plot) |
| Right-click (no drag) | Zoom back out one level (in Zoom mode: a plain left click) |
| Middle-drag, or Shift + wheel | Pan a zoomed chart |
| Ctrl + wheel | Zoom about the pointer (a plain wheel still scrolls the dashboard) |
| Double-click | Show everything (forget the zoom steps) |
| Drag a band's round grips / its top handle | Adjust one band's edges / slide the whole band |
| Click a band's numbered tab | Remove that range (tabs show with 2 or more ranges) |
| Esc | Disarm "+", then clear the selection |

The toolbar has **zoom** and **measure** (which button does what: touch screens have only the left button, so
there the toolbar chooses; in Zoom mode left zooms and right measures) and **enter times** (clock: a start /
end pair per range for typing exact times; it follows the bands, and typing moves them). A zoom-out icon
appears while zoomed and steps back to the previous zoom. The **+** next to Clear adds a range with the next
plain drag (for touch, where there is no Ctrl key). With two or more ranges the result header has **Add up** (the
default: ranges are added up **within each series**; series are never added to each other) and **Compare** (each
range on its own, side by side; both are the same table, so switching only swaps the columns on the right). On a
narrow card the table gives up as little as it must to fit, a step at a time (shorter heads, names cut to the room
that is left, short range times, smaller type, the unit moved into the head, and only then dots and numbered pills),
with the full text on hover or tap, and scrolls only when nothing else is enough.
Hovering the chart shows one shared tooltip.

A small **(i)** appears next to a result only when there is something the screen does not already show: the
per-tier cost, the peak or the extremes, a source other than plain recorder history, holes that were filled. It
turns orange when the estimate is rough. No tooltip repeats what is beside it: a head, a name, a pill or a dot
has one only while it is abbreviated, cut or hidden.

## Compact mode

`compact: true` is for a dashboard tile that used to hold a plain graph. Nothing is lost, it is only put away:

![Compact, with a selection](docs/screenshots/12-compact-expanded.png)

- **It looks like a plain graph until you touch it.** No title row (a configured `title` is drawn small in the strip
  above the plot, beside the unit, at no cost in height). The toolbar appears when the pointer is over the card,
  when anything in it has keyboard focus, or after a tap (and goes away again with a tap elsewhere); it stays up
  while something is selected or zoomed.
- **Idle, it is 184 px high**: the chart height plus 16 px, exactly three rows of the sections grid. Loading, "no
  history" and error messages take the chart's place or lie over it. Set `height` to make the chart taller or
  shorter.
- **A selection opens the full result under the chart**, the same panel as the full card (the table, Add up /
  Compare, the (i) notes), and Clear folds it away again. The card grows while something is selected, so the cards
  below it move down and back.
- "Enter times" opens as a small panel over the chart. `debug: true` adds its drawer below.

### `fixed_height: true`: a tile that must not grow

![Compact with a fixed height](docs/screenshots/09-compact-measured.png)

With `compact: true` and `fixed_height: true` the card is 184 px in every state, and `getGridOptions` asks the
sections grid for exactly those rows.

- **The result is one line where the time labels are** (they give way while something is selected). One series:
  energy, length, average, cost. Several: a dot, the name and the main figure of each; hover, focus or tap a figure
  for its name, average, cost and notes. The (i) has the exact times. When the line is short of room it gives up
  the cheapest thing first: the times, then names are cut to the room that is left, then names become dots, then
  fewer digits with the unit once, then the length, then the cost; only after all that does it scroll sideways.
- Several ranges are added up per series (the tooltips list each range). There is no Add up / Compare table in this
  form.

## Kinds of sensor

The card decides how to measure each series from its `state_class` and unit (or your `kind:`):

| Kind | Typical sensors | You get |
| --- | --- | --- |
| **rate** | power (W, kW, MW); flows (L/min, L/h, m3/h, gal/min, kg/h ...) | the integral: **kWh** (with cost) or a **volume** / mass, plus the average |
| **level** | temperature, humidity, %, V, A, ppm, hPa, speed | **average** (time-weighted), **lowest**, **highest**, **change** from start to end |
| **counter** | a kWh meter, a water meter, a "today" utility meter (`state_class` total / total_increasing) | the **increase** over the range, reset-aware, with cost for kWh |

Series with different units share one chart on **two value axes** (left and right); a third unit is reported
as a problem rather than drawn. Counters are drawn as their raw running value, so they are best with other
counters or on their own card. Details and rules: [docs/DATA-SEMANTICS.md](docs/DATA-SEMANTICS.md).

## Time-of-use cost

Instead of one flat `cost_per_kwh`, describe your rate tiers and when each applies. The measured energy is
split at the tier boundaries and each part is priced at its own rate; the cost figure is the total and the
(i) shows each tier (`peak: 2.29 kWh x $0.5185 = $1.19`). A thin colored strip under the chart shows the tiers
(turn it off with `show_on_chart: false`), and the hover tooltip names the tier. It works for power sensors
and for kWh counters.

```yaml
tou:
  tiers:                       # rate = the all-in $/kWh in that tier (adders and taxes included)
    off-peak: { rate: 0.1073, name: Off-peak, color: '#22c55e' }   # name and color are optional
    mid-peak: { rate: 0.2007 }
    peak:     { rate: 0.5185 }
  default: off-peak            # optional; the first tier listed if omitted
  periods:                     # wall-clock times in Home Assistant's time zone; the first match wins
    - { tier: peak,     days: weekdays, from: "17:00", to: "21:00" }
    - { tier: mid-peak, days: weekdays, from: "07:00", to: "17:00" }
  holidays: [2026-11-26, 2026-12-25]   # optional: whole days in holiday_tier (default: the default tier)
  holiday_tier: off-peak
  show_on_chart: true
currency: USD
```

`days` is `all` (default), `weekdays`, `weekends`, or a list such as `[mon, wed]`. A period may also have
`months: [6, 7, 8, 9]`. A period that crosses midnight (`from: "22:00"`, `to: "06:00"`) is split at midnight,
each half applying to its own day. Daylight saving changes are handled (the windows stay at their wall-clock
times). Cost needs `cost: true` on a series (on by default for the single `entity` form) and non-negative
readings. Fixed monthly charges are not included: this prices the energy in the window.

## What the numbers mean

- Everything is computed from **recorder history** (or 5-minute / hourly **statistics** when raw history is
  gone, for rates and levels), never from chart pixels. It is an estimate from sampled readings, not a meter.
- Missing data is **never counted as zero**. A hole in the middle of the range (a sensor blip, a missing
  statistics bin) is bridged by interpolating between the readings on either side, and the (i) says how much
  was filled (under 1% of the range it is bridged without a word). If more than 20% of the range had to be filled, the (i) turns orange: treat it as a rough
  estimate. A hole at the very start or end cannot be bridged, so that time stays unknown and the result
  covers only the known part.
- Cost is an **energy-only estimate**: kWh x a flat rate, or kWh x each tier's rate. It never applies to
  volume, temperature and the rest.
- Several series are measured **one by one**. They are never added together, because power flows such as
  solar, grid and inverter overlap and a sum would double count. Several ranges of one series are added.
- Negative readings give a net amount and no cost for that series.

## Develop

Needs Node.js (developed on Node 24, npm 11) and, for the browser tests, Edge or Chrome.

```bash
npm ci
npm run dev          # local demo at http://localhost:5199 (synthetic data)
npm run typecheck
npm test             # unit tests (Vitest)
npm run build        # -> dist/ha-power-measure.js, one ES module, no runtime CDN
npm run test:e2e     # browser tests (Playwright, uses installed Edge; PW_CHANNEL=chrome for Chrome)
SCREENSHOTS=1 npm run test:e2e -- screenshots   # regenerate docs/screenshots
```

On Windows with Git Bash, run npm from a Windows-form path (`cd "$(pwd -W)"`) or PowerShell; vitest fails with
"failed to find the current suite" from a `/c/...` path.

Demo scenarios (links on the page, or `?scenario=`): `normal`, `multi` (four series), `levels` (power +
temperature on two axes; add `&only=temp` for a lone temperature), `flow` (water, L/min), `counter` (two kWh
meters, one resetting at midnight, next to a power sensor), `threeunits`, `gap` (15 min sensor outage),
`statsonly` (raw history gone), `nodata`, `kw` (a kW sensor), `badunit` (a non-numeric entity). Other params:
`theme=light`, `rate=0.15`, `tou=1` (a demo schedule), `mode=zoom`, `hours=48`, `debug=1`, `latency=500`,
`refresh=1`, `avg=5`, `stroke=1.5`, `compact=1`, `fixed=1` (with compact: `fixed_height`), `height=200`.

Layout: `src/math` (pure integration, counters, units, time-of-use: no DOM), `src/data` (HA wire formats,
coverage policy, measure orchestration), `src/chart` (SVG chart + selection model), `src/card` (the HA card),
`loader` (the stable one-line resource entry), `scripts` (deploy to HA, recorder cross-check), `dev`
(simulated HA host), `tests`.

## Decisions

See [docs/DECISIONS.md](docs/DECISIONS.md): why this is a self-owned chart and not `ha-better-history`, why
it is a card and not a patch of the native dialog, why series are never summed, and the choices behind
gestures, several ranges, time-of-use and the generalization to other kinds of sensor.

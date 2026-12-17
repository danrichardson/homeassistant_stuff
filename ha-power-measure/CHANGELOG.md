# Changelog

Versions are immutable on the server (`ha-power-measure-X.Y.Z.js`); the loader serves the newest. Roll back
with `bash scripts/deploy-ha.sh --rollback X.Y.Z`. Dates are when the version was deployed to Dan's HA.

## Unreleased (library only; Hearth builds it in)

Hearth's polish round 3 (Dan's 2A): a series may carry `dash` (drawn 5 4 dashed: a setpoint) and `width` (its own
stroke width). Both optional; the card itself sets neither, so its own drawing is unchanged.

## 0.9.1 - 2026-12-01 - never fewer than four time marks; "Now" at the end

Dan's 5A on Hearth's polish sheet: with HA's sidebar open a 24 h chart had two marks (12:00 AM, 12:00 PM).
- `timeTicks(view, offset, target, minTicks = 4)`: a finer step while fewer than four marks fit (24 h: every 6 hours,
  every 3 when wide). A mark on the hour says only the hour ("6 AM").
- A view ending within 5 minutes of now ends in "Now" at its right edge; a mark within 44 px of it gives way. `now`
  (default null: the browser's clock) is the clock it goes by (Hearth passes its own).

## 0.9.0 - 2026-11-30 - a library for Hearth; a held finger reads the chart

Dan, on Hearth's Energy graphs: "Can you bring some of the features from power-measure graph to this graph? ... feel
free to propose extensions to power-measure so we can use it directly." Nothing changes on this card.
- `src/lib.ts`: the chart and its types, built into Hearth from this folder (one copy of the code).
- The chart no longer registers itself: the card registers `ha-power-measure-chart`; Hearth registers its own tag.
- `holdMs` (default null, off): a finger held still shows the read-out under it, then a slide measures; a touch that
  moves first is left to the page. `chart-tap`: a press that measured and edited nothing (Hearth opens HA's history).
- A pointer that cannot be captured (a test's synthetic one) no longer throws.
Known, from before: ui.spec "the panel's head stays on one line" fails at its narrow width (also on 0.8.2's code).

## 0.8.2 - 2026-11-22 - nothing is said twice; the head stays on one line

Dan: "don't present anything where it doesn't add valuable information. If it's on the screen already, it's clutter."
His examples: "Source: Recorder history" (who cares), a pill's tooltip repeating the times beside it, "Energy" over a
head that already says Energy, the same time ranges in every (i). And the panel's head wrapped its buttons onto a second
line instead of shortening first.

- **The (i) only has what the screen lacks.** No source line for plain recorder history (statistics still say so), no
  list of the ranges with their times, no boilerplate. A result with nothing to add has no (i) at all: the (i) in the
  head of the several-series table is gone, and clean rows have none.
- **A hole under 1% of the range is bridged without a word**: no note, no "~". ("Filled 1 gap (3 s)" over three hours
  was noise, and it put an (i) on every row.)
- **Tooltips appear only while something is abbreviated, cut or hidden.** A column head spells itself out only when
  it shows "Avg" or a unit; a name only when it is cut; a dot only when its name is cut or gone; a range pill gives
  back only what its head dropped (the dates, the length). "Add up" and "Compare" have no tooltip. The toolbar
  tooltips are a line each.
- **The panel's head stays on one line.** Short of room, the times go short ("3:12 PM-5:38 AM", the dates on hover),
  then Clear becomes an x; it wraps only if even that does not fit.
- A tooltip near the right edge now opens leftward from its icon instead of landing far to its left.
- The table fit no longer tolerates a pixel of overflow, re-checks itself when the table changes size without the card
  resizing (a font arriving late), and measures only in layout pixels (a zoomed dashboard). Dan's Compare screenshot
  showed a scrollbar beside cut names; it could not be reproduced in the demo, so this is hardening, not a known fix.
- The fixed-height line follows the same rule: a figure's tooltip has the name only when the name is a dot or cut, the
  exact figure only when digits were dropped; the (i) has the times only once the line dropped them.

## 0.8.1 - 2026-11-22 - compact expands on a selection

Dan, looking at 0.8.0 on the Essential tile next to the full card: "It doesn't expand like the power measure page
does. Is there a way to correct for this? I will be overhauling the dashboard soon, so things can change."

- **A compact card now opens the full result panel under the chart when something is selected**, exactly as the full
  card does (the table, Add up / Compare, the (i) notes), and folds back to 184 px on Clear. Idle it is unchanged: no
  title row, hidden toolbar, a plain graph. No dashboard edit is needed: a card with `compact: true` gets this on
  reload.
- **`fixed_height: true`** (with `compact: true`) keeps what 0.8.0 did: the one-line result over the time axis and a
  card that is 184 px in every state. Only that form asks the sections grid for fixed rows now.

## 0.8.0 - 2026-11-22 - compact mode: a plain graph until you touch it

For the Essential dashboard tile, where the card replaces a plain apexcharts graph and must not push the page around.
Nothing changes for a card without `compact: true`.

- **`compact: true`.** No title row (a configured title is drawn small above the plot, beside the unit, at no cost
  in height). The toolbar is hidden until the pointer is over the card, something in it has keyboard focus, or the
  card is tapped; it stays up while something is selected or zoomed. Hidden, it takes no clicks, so a drag can start
  under it.
- **A fixed height.** 184 px (a 168 px chart and 8 px of padding), exactly three rows of the sections grid, in every
  state: loading, no history, selected, zoomed, times open. `getGridOptions` asks for those rows.
- **The result is one line where the time labels were**, so selecting never moves anything. One series: energy,
  length, average, cost. Several: a dot, the name and the main figure of each, and each is a button whose tooltip has
  the name, the average, the cost and the notes. The (i) has the exact times, a + adds a range and an x clears.
- **The line gives things up cheapest first and scrolls last**, like the table: the times; then names cut to exactly
  the room that is left (down to about six letters); then names as dots; then fewer digits with the unit once; then
  the length; then the cost. Four series fit a 360 px phone without scrolling.
- "Enter times" opens as a small panel over the chart instead of a row under it.
- **`height`** (120-600 px) sets the chart height in either mode.
- Not in compact mode: the Add up / Compare table (ranges are added up; the tooltips list each range).
- Screenshots regenerated (they were from 0.3), with four of compact mode.

## 0.7.2 - 2026-11-22 - the table gives up as little as it must to fit

Dan: 0.7.1 went too far on a small card (dots when there was room for letters, room beside the range pills left
unused). It should collapse gracefully, only when that helps, and scroll only as the very last resort.

- **A graded fit instead of an on / off switch.** The card shows everything when it fits (no gap between a name and its
  numbers). When it does not, it gives things up one kind at a time, cheapest loss first, and stops as soon as the table
  fits: lengths dropped from the range heads and "Average power" -> "Avg power"; series names cut to the room that is
  left (down to about six letters, with the whole name on hover); range times shortened ("1:13-8:36 PM"); a little
  smaller type and tighter cells; the unit moved from every figure into the column head ("kWh"); fewer digits; and only
  then names as dots and ranges as numbered pills. Taking back units, digits or type never cuts names below about
  eleven letters, so a readable name beats a unit in every cell.
- **Scrolling is the last resort**, and then with everything given up so it scrolls as little as possible.
- Dots and pills double as tooltips: hover, focus or tap a dot shows the whole name (and the notes) whenever the name is
  cut or hidden; a range pill shows its times and length whenever they are not all shown.
- Deciding takes about 5 to 20 ms (a measured greedy search, not a render per step), on resize and on a new result.

## 0.7.1 - 2026-11-22 - one table for Add up and Compare, dots on narrow cards

Dan's first look at 0.7.0: the display jumped between Add up and Compare, Add up left a wide gap between a name and
its numbers on a wide card, and a narrow card wasted space on names.

- **Add up and Compare are one table.** A row per series either way, the same name column and header rows; Add up has
  one "All" column group, Compare one group per range. Switching only swaps the columns on the right (the left edge,
  the name column, the first figure of every row and the row heights do not move).
- **Numbers sit next to their names.** The table takes the width of its content, left aligned, instead of the name
  column filling the card.
- **Narrow cards: dots and pills.** When the roomy table does not fit the card, a series row shows only its colored
  dot and a range column shows only its numbered pill; hover, focus or a tap shows the name (and the notes that the
  (i) carried) or the range's times and length. A dot gets an orange ring when its figures are rough. The card goes
  back to names and times by itself when it is widened. Two ranges of four series fit a 390 px phone without scrolling.
- Zoom mode is unchanged by request: left click zooms back out, right click is the measure button.

## 0.7.0 - 2026-11-22 - times and bands in step, zoom steps back, compare (deployed 2026-11-22)

- **Typed times and bands are one selection.** The "enter times" panel has a Start / End pair per range
  (numbered like the tabs) that follows every drag, resize and slide, and typing a time moves the band. There is
  no button: it applies when the typing settles (or when you leave the field). A range that is not on screen
  brings the chart along (the view slides to it, or widens when the range is longer than the view). Times before
  the loaded history are pulled back to it and the field shows what was used; an end before the start, or a range
  wholly outside the chart, is refused with a message.
- **Click a numbered tab to remove that range** (the whole tab, not only its x); it turns red under the pointer.
- **Zoom steps back one level at a time.** The zoom-out icon returns to the previous zoom (then to everything).
  A right-click with no zone dragged does the same in Measure mode (a plain click in Zoom mode). Double-click
  still shows everything at once. Pan and wheel zoom do not add steps.
- **Add up / Compare** toggle in the result header when there are two or more ranges. Compare shows each range
  on its own: a column group per range for several series (a row per series), a row per range for one series.
  It scrolls sideways inside its frame, with the series names fixed on the left.
- **Readable tables.** The result panel no longer stretches across a wide card (720 px at most); long series
  names are cut short with "..." and show in full on hover.
- Faster chart interaction: the drawn lines and axes are computed once per data / window / size instead of on every
  mouse move (hover render 7.6 ms -> 4 ms at 24 h, 11 ms -> 3.5 ms at 48 h in the demo).
- `debug: true` also shows how long the window load took, by step (`loadTimingMs`).

## 0.6.0 - 2026-11-21 - any numeric sensor

- A series is now a **rate**, a **level** or a **counter**, decided from `state_class` and the unit (or `kind:`).
  Flows (L/min, m3/h, gal/min ...) integrate to volumes; temperature, humidity and the rest give average /
  lowest / highest / change; kWh meters and "today" utility meters give the reset-aware increase (with cost).
- Two value axes (left and right), one per unit; a third unit is reported, not drawn. Axes for levels and
  counters fit their own range instead of starting at zero.
- Tables have a Total column only when some series has a total, and name the columns after what they hold.
- Internal rename away from power words (`watts` -> `value`, `signedKwh` -> `signedQty`, ...); no change to
  the power numbers (the whole truth table still passes).
- An entity whose state is not numeric is reported as such instead of "unsupported unit".
- New demo scenarios: `levels`, `flow`, `counter`, `threeunits`.

## 0.5.0 - 2026-11-21 - time-of-use cost

- `tou:` schedule (tiers with all-in rates, weekday / weekend / month / holiday periods, wall-clock times in
  HA's zone). Energy is split at the tier boundaries (bridged gaps split along their ramp) and priced per tier;
  the (i) shows each tier. A colored strip under the chart shows the tiers and the tooltip names them.
  Daylight saving handled.
- `tou` and `cost_per_kwh` cannot be used together.

## 0.4.0 - 2026-11-21 - measure by default, several ranges

- The card opens in **Measure**. Right-drag zooms, middle-drag / Shift + wheel pans, Ctrl + wheel zooms.
- **Several ranges:** Ctrl / Cmd / Shift + drag adds one; "+" does the same for touch; numbered tabs with an x
  remove one; the result is the total per series; overlapping ranges merge.
- The reset-zoom icon appears at the left of the toolbar while zoomed.

## 0.3.0 - 2026-11-20

Gap interpolation and the rough-estimate flag, (i) notes, icon toolbar, slide handle, held-value lines for
sensors that report only on change.

## 0.2.0 - 2026-11-20

Several series on one chart, measured separately; draggable selection edges; auto refresh.

## 0.1.x - 2026-11-19

First version: one power sensor, drag to zoom or measure, kWh / average power / flat cost.

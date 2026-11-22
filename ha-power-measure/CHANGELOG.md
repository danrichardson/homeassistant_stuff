# Changelog

Versions are immutable on the server (`ha-power-measure-X.Y.Z.js`); the loader serves the newest. Roll back
with `bash scripts/deploy-ha.sh --rollback X.Y.Z`. Dates are when the version was deployed to Dan's HA.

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

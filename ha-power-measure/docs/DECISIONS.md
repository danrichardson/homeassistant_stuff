# Decisions

## D1. A custom Lovelace card, not a change to the native history dialog

The native more-info history graph cannot be extended from outside, and patching or monkey-patching
Home Assistant's frontend would break on updates. A custom card uses only the public card contract
(`setConfig`, `hass`, `getCardSize`) and the existing authenticated `hass.callWS`. Removing the
resource restores stock behaviour. Browser Mod can optionally show the card in place of the
more-info popup (D5).

## D2. Self-owned SVG chart, not `ha-better-history` (M0 spike result)

Spike done 2026-11-19 against `KipK/ha-better-history` at commit
`4ce90f68def15b708f0179f4b891a7196c469a0f` (package 0.5.0, 2026-10-22, MIT). Read, not run.

Findings:

- Its graph drag **pans**. Zoom is wheel, pinch, or a range slider. There is no drag-to-zoom and no
  drag-to-select, so the native "drag a band" expectation cannot be met without changing it.
- The pointer handlers (`_onGraphPointerDown/Move/End`, `_moveGraphMouseDrag`, touch gesture code)
  are `private` methods inside one 3,854-line component (`src/ha-better-history.ts`). The only public
  range events are `range-changed` and `view-range-changed`. There is no selection event.
- Adding a Measure mode means forking that file and carrying a patch through a fast-moving 0.x
  package, or reaching into its shadow DOM. The brief rejects both as the permanent design.
- The package's strengths (multi-series, attribute picker, export/import, climate overlays) are
  things this product explicitly does not want.

Decision: the "small self-owned SVG chart for one numeric series" branch of the brief's go/no-go
matrix. It started at ~400 lines and is now ~500 (`src/chart/history-chart.ts`) and gives native-style drag-to-zoom in Zoom
mode and drag-to-measure in Measure mode through one gesture path, with selection held as time.
The pure selection/gesture logic lives in `src/chart/selection-model.ts` and is unit tested.

Cost accepted: no multi-series, no attribute picker, simpler tooltip. Revisit only if multi-series
comparison becomes a requirement.

## D3. Source policy: finest full coverage wins; hourly is a last resort

`pickBestResult` (src/data/coverage.ts): among raw and 5-minute results the finest source with full
coverage wins, otherwise the greatest coverage (ties to the finer source). Hourly means are used only
when raw and 5-minute have **no** usable data.

Why: found by a browser test. With a 15 minute sensor outage, raw and 5-minute results were partial,
but an hourly bin reported 100% coverage (a statistics mean cannot show a gap inside its hour) and
won, hiding the outage behind a coarse estimate. Hourly now cannot replace real finer data.

Known limitation: a 5-minute bin that is only partly populated still counts as fully covered, so
5-minute statistics can overstate coverage slightly versus raw. HA's statistics do not expose how many
samples fed a mean.

## D4. History window and caching

Up to 48 hours: fetch raw history once per load for the whole window, draw from it, and compute every
selection locally (verified by a test: two selections cause no further queries). Beyond 48 hours
(max 168): draw from 5-minute statistics and fetch raw only for a selection. This bounds the cost for
very chatty sensors. Selections use a request-generation guard so slow replies cannot overwrite newer
ones.

## D5. Browser Mod is optional and unverified

Documented in BROWSER-MOD.md from the handoff and upstream docs. Not tested here (no access to a Browser
Mod install). The standalone card is the supported path.

## D6. Things deliberately not built

Python integration, backend, database, recorder writes, multi-sensor sums, solar/battery topology,
HACS packaging, a visual card editor (YAML only), CDN loading, telemetry. (Time-of-use pricing was on this
list until 0.5; see D12.)

## D7. TypeScript without decorators

Lit components use `static properties` with `declare` fields instead of decorators, so the build does
not depend on decorator/`useDefineForClassFields` settings in TypeScript 7 or the bundler.

## D8. "One sensor only" became "several sensors, measured separately" (2026-11-20)

The handoff's v1 measured one explicitly configured entity and warned against silently summing curves.
The goal changed: replace the apexcharts "Energy Balance" card (four series) on the dashboard. The card now
takes a `series` list (max 8) on one shared axis.

What stayed: each series is integrated on its own with the same rules, quality labels and sources, and
results are shown per series. **Nothing is ever added across series**, because solar, grid, inverter and
battery flows overlap. Cost is opt-in per series (`cost: true`) so it is not printed next to solar.

What it costs: one history request for all series (not one each), per-series statistics fallback, a
results table instead of the big single-sensor panel, and a shared tooltip. Not supported: a second Y
axis, smoothed curves. The single-`entity` form is unchanged.

Also added in the same change: draggable selection edges (Measure mode only, time-based, a click on an
edge changes nothing), display-only averaging (`display_average_minutes`), and auto refresh that never
moves the window under a selection or a zoom.

## D9. Interpolate small holes, flag rough results, move notes into an (i) (2026-11-20)

Feedback from the live card: a result showed "Incomplete history: 100% covered" in orange for a sensor blip
(the old rule treated any hole as partial, and the message rounded the coverage to 100%). The notes were also
cluttering the panel.

Decision: bridge interior holes by interpolation and say so; keep "partial" only for holes at the range edges
where there is no neighbour; add one rough pass/fail (bridged time over 20% of the range). All notes (source,
filled gaps, partial bins, the not-a-meter disclaimer) moved into a single (i) per result, orange only when
the estimate is rough. The source search keeps going when raw history is mostly interpolated.

UI changes in the same pass: Zoom / Measure / Enter-times as icons; no result box until something is selected;
the separate "Refresh" and "Reset zoom" buttons removed (auto refresh covers the first; clicking the Zoom icon
again, or double-clicking the chart, covers the second); a slide handle to move the selected window.

Also fixed: lines for sensors that report only on change were drawn as slopes between sparse points; they are
now drawn as held values.

## D10. Measure is the default, and the mouse buttons choose the action (2026-11-21, v0.4)

Dan's use is measuring; zooming is secondary. The card now opens in Measure. Left-drag measures, **right-drag
zooms**, middle-drag (or Shift + wheel) pans, Ctrl + wheel zooms about the pointer, Ctrl / Cmd / Shift +
left-drag **adds** a range, double-click resets the zoom. In Zoom mode (toolbar) the two buttons swap.

Touch has no secondary button, so touch follows the toolbar mode, and a "+" next to Clear arms exactly one
additive drag (there is no Ctrl key on a phone). The right-button context menu is suppressed over the plot only.
A reset-zoom icon appears at the LEFT of the toolbar while zoomed, so the fixed buttons never move.

Rejected: keeping Zoom as the default; modifier keys for zoom (Shift-drag is "add"); wheel zoom without Ctrl
(it hijacks scrolling a dashboard). Not done: panning by touch (reset and zoom again).

## D11. Several ranges, added within a series only (2026-11-21, v0.4)

The selection is a list of disjoint ranges (merged when they overlap or touch, so nothing is counted twice).
The result for a series is the sum over its ranges; the (i) lists each range; numbered tabs with an x appear on
the bands only when there are two or more. A range that cannot be loaded counts as unknown time, never zero.
Series are still never added to each other (D8). The selection is stored as time, like the single range was.

## D12. Time-of-use is an inline schedule, priced from energy split by tier (2026-11-21, v0.5)

`tou:` in the card config lists tiers (each with an all-in `rate`) and periods. The energy of a selection is
split at the tier boundaries and each part is priced at its own rate (`src/math/tou.ts`). The installed
Solarseed Peak Shaver has the hour windows but exposes no $/kWh sensor, and the sibling TOU integration may not
be installed everywhere, so the card owns a small, portable schedule. The effective rates printed by the
Johnny Solarseed calculator can be pasted as `rate`. DST is handled by cutting at the offset change.

Deferred: reading prices from a rate sensor's history (`rate_entity`), a seasons / holidays calendar from the
integration's YAML contract, fixed charges.

## D13. Generalize by kind of series, not by chart type (2026-11-21, v0.6)

"Any x / y" is any numeric sensor over time (Home Assistant's history is a time series, so x is always time;
an X-versus-Y scatter would be a different product). A series is a **rate** (integrate: energy, volume), a
**level** (average / lowest / highest / change) or a **counter** (reset-aware increase). The kind comes from the
config, then `state_class`, then the unit (see DATA-SEMANTICS.md). At most two value axes (one per unit).

The internal names lost their power bias for this: `watts` -> `value`, `signedKwh` -> `signedQty`,
`EnergyResult` -> `QuantityResult`, `PowerState` -> `ValueState`. Power is the same code with
`unit: "W"`, `qtyUnit: "kWh"`. Counters are drawn as their raw running value (no derivative) and measured from
raw history only. Not done: a statistics-based fallback for counters, more than two axes, per-series
smoothing of levels.

## D14. One selection, edited three ways; zoom is a stack; Compare is a view of the same results (2026-11-22, v0.7)

The measured ranges (`_selections`, time in ms) are the only state. A drag, a resize, a slide, a tab click and the
typed Start / End fields all produce a new list of ranges and go through the same `_runMeasure`, so the band, the
fields and the numbers cannot disagree. Typed times apply after 450 ms of quiet (each digit is a valid time on its
own in a datetime-local field) or when the field loses focus; a field the user did not touch keeps its exact
milliseconds (the field shows only seconds). Times are clamped to the loaded window and the fields are rewritten
with what was used; reversed or wholly-outside times are refused with a message, never silently swapped. After a
typed change the view is revealed (`revealRange` in `selection-model.ts`): unchanged if the range is visible, slid
if it fits the current length, widened if it is longer. Revealing does not add a zoom step.

Zoom keeps a history (`pushView` / `popView`, at most 24 levels): a drag-zoom pushes the view it left; "zoom out"
pops one, and with an empty history it goes to the whole window. Wheel zoom and pan change the view without adding
steps. A zoom press that never became a zone (right-click in Measure mode, plain click in Zoom mode, mouse only) is
the same "back". Rejected: a global "undo" that also undoes selections (more state, not asked for).

Add up vs Compare is presentation only: `measureRanges` already returns the combined result and, in `parts`, each
range's own `QuantityResult`, so Compare reads `parts` and adds no new calculation. Layout choice (Dan left it to
us): range-major column groups, so one range's total, average and cost stay together and the same figure of
different ranges sit next to each other across groups; the first column is sticky and the frame scrolls
sideways when there are many ranges. One series gets a row per range instead (more natural than a one-row table).
The toggle says "Add up", not "Total", so it can never be read as a total across series (D8).

The result panel takes the width of its table (at least 24rem for its header, at most the card) because on a wide card
the eye had to cross the screen from a name to its numbers. Names truncate with "..." (over 20rem) and carry a `title`.

Revised the same day after Dan's first look (v0.7.1; superseded below by the graded fit of v0.7.2): Add up and Compare were two different tables and the switch
jumped. They are now ONE table (`_renderRangesTable`): a row per series, a sticky name column, Add up = one "All" column
group, Compare = a group per range, so only the columns to the right change. When the roomy table does not fit the card
(`_fitTable`, measured after each render and on resize) the card goes compact: a series is its dot, a range is its
numbered pill, and the shared tooltip (hover, focus or tap, via `_hint`) carries the name, notes or times. The width at
which it would fit is remembered, so growing the card restores names by itself; a different table (view, range count,
series count) is always tried roomy first. Not done, kept in reserve for when space is still short: fewer significant
figures, a symbol instead of "Energy", units moved from the cells to the heads. One series with several ranges still uses
the big tiles for Add up and a row-per-range table for Compare.

Revised again (v0.7.2). 0.7.1 had two states, roomy or compact, and Dan found it went to dots when there was still room
for letters. His rule: show everything if it fits; otherwise fill the space with hints and let the tooltip carry the
detail; only if even that cannot avoid scrolling reduce things dramatically (dots, symbols, fewer digits); scroll last.
`_fitTable` implements that as moves with a loss each: `fd` lengths out of range heads (1), `fn` names cut to the room
(2), `fr` short range times (2), `fs` snug type (3), `fu` unit into the head (4), `ff` fewer digits (4), `fp` names as dots
(6), `fq` ranges as pills (6). The markup carries a variant for each move and CSS shows the one in force, so trying a
combination is a class change and a layout, not a render. Search: everything whole if it fits (one layout); else if the
smallest combination does not fit, scroll with everything given up; else start from the smallest and take things back,
names and range heads first, keeping each only if it still fits. Names are the flexible part (they take exactly the
room left, at least about six letters, four when snug), and taking back units, digits or type must leave names about 110
px (eleven letters). Rejected: a fixed ladder (at 348 px it chose dots with 66 px spare, where cut names plus the unit in
the head would have fit), and trying every combination cheapest-first (up to 120 ms). Where the numbers live: the costs and
`MIN_NAME_PX` / `COMFORT_NAME_PX` are in `power-measure-card.ts` next to `_fitTable`; the variants are `.h-f/.h-s/.h-t`
(heads), `.rt-f/.rt-s` and `.nm-f/.nm-s` (range text), `.n/.n-b/.u` (figures) in `_renderRangesTable` and the CSS under
"fitting a result table". Not done: symbols other than the unit for a head, dropping the cost column, or a different
step order per sensor kind. When a table scrolls it keeps the series dots (or names) fixed on the left.

## D15. Compact mode: put things away instead of taking them out (2026-11-22, v0.8)

The Essential tile held a plain graph, and the full card is taller and grows when something is selected. Dan's
rule: no new clutter, a plain graph until you touch it. So `compact: true` removes nothing; it hides the toolbar
until hover, focus or tap, and it makes the height a constant.

- **Height is fixed, not "usually the same".** 168 px of chart plus 8 px padding is 184 px, three rows of the
  sections grid (56 px rows, 8 px gaps), and `getGridOptions` returns `rows: 3` so a section reserves exactly that.
  Every state keeps it: the loading and error messages are given the chart's height, "no history" and the
  per-series problems lie over the chart, the times panel floats. Only `debug: true` grows the card (then
  `rows: "auto"`). The Essential card is nested in a stack card, where the grid options are not used and the
  intrinsic height is what counts: that is why the height had to be intrinsic, not left to the grid.
- **The result is one line over the time axis.** The other places were worse: above the plot it fights the toolbar
  for width on a phone; inside the plot it covers the lines near zero, which is where power sits; below the chart it
  either reflows the page or reserves an empty row forever. The time labels are the cheapest thing to lose while a
  range is selected (the grid lines stay, the line shows the range's times when it has room, the (i) always has
  them). The chart leaves the labels out (`timeLabels`) instead of the line covering them, so a translucent theme
  shows nothing through.
- **Several series are a dot, a name and one figure each**; the rest (average, cost, source, each range) is in the
  figure's tooltip. The Add up / Compare table is not offered in compact: it cannot fit a line, and a floating table
  over a 168 px chart hides what was measured. Ranges are added up.
- **The fit follows D14's rule** (give up the cheapest first, scroll last), as levels 0-5 in `_fitStrip`. Nothing in
  the line shrinks by itself: the card measures how many pixels are missing and cuts the names to exactly the room
  left (longest first, to one common width), going to dots only when a name would keep less than about six letters.
  The first try let flexbox shrink the names; a button does not shrink below its content, so the figures overlapped
  the (i), and with that fixed it went to dots with 250 px spare: the 0.7.1 mistake again. Order after the names:
  fewer digits and the unit once, then the length (the band shows it), then the cost (only the tooltip has it then).
- **Touch.** There is no hover, so a touch inside the card raises `_engaged`, which keeps the toolbar up until a
  press lands outside the card (one capturing `pointerdown` listener on the document). The toolbar also stays up
  while a selection, a zoom, the times panel or an armed "+" exists: on a phone the zoom-out button is the only way
  back.
- **A title, but not a title row.** The old tile had a title and this card has no legend, so a configured `title` is
  drawn small in the 26 px strip above the plot, beside the unit. Without `title` nothing is drawn (the full card's
  fallback to the entity name and its live value is not used).
- `height` became an option for both modes, because "a little taller" should be a YAML edit, not a release.

Not done: filling a taller grid cell when someone gives the card more rows than it asks for (the chart height is a
number, not "what is left"; set `height`); the Compare table; a legend.

Revised the same day (v0.8.1), after Dan saw 0.8.0 on the Essential tile beside the full card: "It doesn't expand like
the power measure page does ... I will be overhauling the dashboard soon, so things can change." The brief (written
by an earlier agent, not by Dan) said the result must never reflow the page; Dan would rather have the whole result
and let the page move. So the two were split. `compact: true` is now only "a plain graph until touched": a selection
opens the same result panel as the full card under the chart, and the card grows. The one-line result and the
constant height moved behind `fixed_height: true` (compact only), with everything above about the line still true
for that form. The default follows what Dan asked for, so his tile changed on reload with no dashboard edit.
Rejected: an expand button on the one-line result (one more control, and he wants the table every time); making
`compact` take values such as `fixed` (a mixed-type option is awkward for a visual editor). Lesson: "never reflows"
was a guess about what he wanted; ask, or ship the fuller result first (his rule: give things up only when you have
to).

## D16. Nothing is said twice (2026-11-22, v0.8.2)

Dan's rule, in his words: do not present anything that adds no valuable information; if it is on the screen already,
it is clutter. It applies to tooltips as much as to the panel, and an icon that opens boilerplate is clutter too.

- A tooltip's lines are decided when it opens, from what is on screen then (`TipLines` may be a function of the
  element; an empty list opens nothing). So a pill, a dot, a name or a head has a tooltip only while its text is
  abbreviated, cut or hidden, and the tooltip holds only the missing part.
- `_notesFor` has no source line for raw recorder history, no ranges, no disclaimer. An (i) with no lines is not
  rendered. The several-series head lost its (i) ("each series is measured separately" was the same sentence forever).
- A bridged hole under `NEGLIGIBLE_FILLED_FRACTION` (1% of the range) gets no note and no "~". It is still counted
  (`filledSeconds`, the debug drawer). The 20% rule for "rough" is unchanged.
- The panel's head follows D14 too: one line; short times (h1), an x for Clear (h2), wrap last (h3) in `_fitHead`.

Before adding any text, tooltip or icon: is it already visible? Then leave it out. Lesson from the same review: the
fit rule (D14) covers every row of the card, not only the table; anything that wraps or scrolls before it has
shortened breaks it.

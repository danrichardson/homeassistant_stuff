# Live check: 0.6.0 on the real Home Assistant

Written for Dan (or Claude in Chrome acting for him) at the "Power Measure" dashboard. Everything from 0.3 on was
only tested against the demo; this is the 10 to 15 minute pass that turns "tested" into "seen working". Each step
says what you should see. If something differs, note the step number and what you saw (a screenshot of the card
with `debug: true` open is the most useful thing to send back).

Nothing here changes Home Assistant itself. Steps 6 and 7 edit only the test card on the "Power Measure" dashboard
(`http://192.168.29.83:8123/power-measure`). Keep the YAML you replace so you can paste it back.

> 2026-11-22: Dan has used 0.7.0 to 0.7.2 on his real 4-series card and reports the gestures, several ranges, typed times,
> zoom steps, Add up / Compare and the narrow layouts working (steps 1 to 3 below, not ticked item by item). Steps 4 to 9
> are still open. The 0.7 additions are in steps 2 and 3.

## 0. Before you start

- `bash scripts/deploy-ha.sh --check` (from `ha-power-measure/`, via `cd "$(pwd -W)"` in Git Bash) shows
  `0.6.0` served and matching. Roll back with `--rollback 0.3.0` if the card is broken (DEPLOY.md).
- Open the dashboard and hard reload (Ctrl+Shift+R). The browser console should show no red errors mentioning
  `ha-power-measure`.
- On the card, set `debug: true` for this session if you want the drawer (version, exact UTC selection, source, gaps).
  Remove it afterwards.

## 1. The basics (2 min)

| Do | Expect |
| --- | --- |
| Look at the toolbar | The measure icon is on (it opens in Measure); no result box until you select something |
| Left-drag across a stretch of the four-line chart | A shaded band with two round grips; a table with one row per series (kWh, duration, average, and a cost only where `cost: true`) |
| Hover the small (i) beside a result | The source (recorder history), each range, and any holes that were filled. Orange only if the estimate is rough |
| Hover the chart | One shared tooltip with all four values and the time |
| Press Esc | The selection clears |

## 2. Gestures (3 min)

| Do | Expect |
| --- | --- |
| Right-drag across the plot | It zooms in, and **no browser context menu appears** over the plot (it still appears outside the plot) |
| Zoomed: Shift + wheel, or middle-drag | The view pans, stays inside the loaded window |
| Ctrl + wheel over the plot | Zooms about the pointer. A plain wheel still scrolls the page |
| Double-click the plot | Everything shows again; the zoom-out icon at the left of the toolbar appears only while zoomed |
| Zoom in twice, then click the zoom-out icon (or right-click the plot without dragging) | Each click goes back ONE zoom level; the last one shows everything |
| Zoom, then left-drag | The measured numbers cover the real times you dragged, not the pre-zoom ones |
| Drag a band's grip, then its top handle | The edge moves; the whole band slides. A plain click on an edge changes nothing |
| Click the zoom icon, then repeat | In Zoom mode the buttons swap (left zooms, right measures) |

## 3. Several ranges (2 min)

| Do | Expect |
| --- | --- |
| Measure one stretch, then Ctrl (or Cmd, or Shift) + left-drag a second one | Two bands with numbered tabs 1 and 2, each with an x. The results are the **sum within each series**; the (i) lists each range's own value |
| Click tab 1 (anywhere on it) | The range goes; one band left; tabs disappear; numbers equal that one range |
| Click "Compare" in the result header | Each range on its own, side by side (a row per range for one series; a row per series with a column group per range for several). "Add up" goes back |
| Click the clock icon, drag or slide a band, then type a new Start | The Start / End fields follow the drag; typing moves the band; a time off screen brings the chart to it |
| Add a range that overlaps another | They merge into one band (nothing double counted) |
| Click the "+" next to Clear, then a plain drag | Adds a range (this is the touch path; it disarms after one use) |
| Look at the table | Series are never added to each other; there is no grand total across series |

## 4. A hand check of one number (2 min)

Pick one series (Grid Use is the easiest) and a 1 hour stretch. The card says **E kWh** and **P W average**.
Check `E` is about `P x hours / 1000`. For an independent look, `scripts/xcheck-recorder.sh` integrates the
recorder database for the same UTC range (use the exact times from the `debug` drawer). They should agree within
the edge error of the drag (a few percent for a stretch that short).

## 5. Phone or Companion app (3 min, optional but worth doing once)

On the phone: the toolbar zoom / measure toggle chooses what a drag does (there is no right button); "+" arms
one add; tap the (i) to pin its text; no horizontal page scroll at 360 px. Pan by touch is not built (reset and zoom
again).

## 6. Time-of-use (5 min)

Edit the card on the test dashboard (pencil, then the card's YAML) and add, keeping everything else:

```yaml
currency: USD
tou:
  tiers:
    off-peak: { rate: 0.1073 }
    mid-peak: { rate: 0.2007 }
    peak:     { rate: 0.5185 }
  periods:
    - { tier: peak,     days: weekdays, from: "17:00", to: "21:00" }
    - { tier: mid-peak, days: weekdays, from: "07:00", to: "17:00" }
  holidays: [2026-11-26, 2026-12-25]   # check the utility's actual list
```

and `cost: true` on the Grid Use series. **First confirm the three rates with Dan**: they came from the helper
templates in his HA and the audit says they may have drifted.

| Do | Expect |
| --- | --- |
| Look under the chart | A thin colored strip with the tiers (turn off with `show_on_chart: false`); the hover tooltip names the tier |
| Measure a stretch **entirely in one tier** | cost = kWh x that tier's rate (do the multiplication yourself) |
| Measure a stretch **crossing 17:00 or 21:00 on a weekday** | The (i) lists each tier, `peak: 2.29 kWh x $0.5185 = $1.19` style; the tier kWh values add up to the total kWh; cost = the sum of the tier costs |
| Measure a weekend or the holiday | All in the off-peak (default) tier |
| `tou` together with `cost_per_kwh` | The card shows a clear config error rather than guessing |

Then decide with Dan whether the `tou:` block goes on the real dashboard cards (HA-UI-TASKS.md, Task D).

## 7. Other kinds of sensor (5 min)

Add series to the test card, one at a time (YAML), and look at each:

| Add | Expect |
| --- | --- |
| A temperature sensor | A second, right-hand value axis; selecting gives average / lowest / highest / change (no kWh, no cost) |
| A kWh meter that keeps counting (`state_class: total_increasing`) | The **increase** over the selection with cost if `cost: true`. Compare with the meter's own change in the history graph |
| A daily utility meter (for example a "today" meter), with a selection that spans local midnight | The increase is positive and sensible (the reset at midnight is handled, and the (i) says how many resets). A negative or giant number here is a bug: report it |
| A third unit (for example a % sensor next to W and C) | The third series is reported as a problem, not drawn on a made-up axis |
| A non-numeric entity (a switch) | A plain message that it is not numeric |

If a sensor is classified wrongly, set `kind:` on it (`rate`, `level` or `counter`) and tell the next agent the
sensor's real `unit_of_measurement` and `state_class`: that is exactly the real-world fact the demo could not give.

## 8. The statistics path (1 min)

Set `hours: 96` (above 48 h the lines come from 5-minute statistics, fetched with min / max). The chart should
draw all series with no error. This is the first time the `recorder/statistics_during_period` reply (including
`min` and `max`) is read from a real HA. Put `hours` back afterwards.

## 8b. Compact mode (2 min; the Essential tile has `compact: true` since 2026-11-22)

On the Essential dashboard (0.8.1 or later):

- [ ] With the pointer away: only the graph and a small title above the plot. No toolbar, no title row.
- [ ] Pointer over the card: three small buttons at the top right. Tab reaches them too.
- [ ] Drag a range: the result table opens under the graph, as on the Power Measure page; the cards below move
      down. Clear: it folds away and they move back.
- [ ] On a phone: a tap shows the toolbar, a tap elsewhere hides it; the table fits the tile without scrolling.
- [ ] Optional, the `fixed_height: true` form (seen working on the real tile as 0.8.0): one line where the time
      labels were, a dot and a kWh figure per series, and nothing below moves.

## 9. Report back

Fill in, or just tell the next agent:

- Steps that worked, steps that did not (number and what you saw).
- Real `unit_of_measurement` / `state_class` of any sensor you added.
- The tier rates you confirmed or corrected.
- Anything that felt like clutter or an annoyance (Dan's rule: remove it, do not add to it).

Then update the "NOT verified live" paragraph in HANDOFF.md section 9, the README status table, and the
`ha-power-measure-project` memory note so the next session does not re-check what is already seen.

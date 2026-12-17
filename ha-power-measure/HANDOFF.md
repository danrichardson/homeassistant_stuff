# HA Power Measure - handoff (read this first)

Written 2026-11-20, updated 2026-11-21 (0.4 - 0.6) and 2026-11-22 (0.7, 0.8) by the agents that built it, for the agent that continues it.
**Start with the "Start here" section of [docs/NEXT.md](docs/NEXT.md) if you only want to know what to do now.**
Project directory: `homeassistant_stuff/ha-power-measure/`. Current version **0.8.2** (compact mode, quieter tooltips; 0.8.0 to 0.8.2 deployed to Dan's HA 2026-11-22, like 0.7.0 to 0.7.2 earlier that day). 0.7.2 is committed on `main` of the
`homeassistant_stuff` repo on 2026-11-22 at Dan's request (local commits only: **not pushed; the GitHub remote is PUBLIC and
the docs name his LAN IP and Proxmox hosts, so never push without asking him**; `node_modules/`, `dist/`, `test-results/`
are git-ignored). **0.8.0 to 0.8.2 are in the working tree, NOT committed** (Dan commits when he asks for it).
What changed when: [CHANGELOG.md](CHANGELOG.md).

**2026-12-01, 0.9.1 (deployed): at least four time marks, "Now" at the end** (Hearth's polish, Dan's 5A; CHANGELOG).
**2026-11-30, 0.9.0 (deployed): Hearth builds this chart in.** `src/lib.ts` exports the chart; the chart no longer
registers itself (the card registers `ha-power-measure-chart`, Hearth `hearth-chart`); `holdMs` (a held finger reads,
then slides to measure) and `chart-tap` are opt-in, so this card is unchanged. A change to `src/chart/` now ships in
Hearth too: run both projects' tests (`../hearth`: `npm run gate`). Known: ui.spec "the panel's head stays on one
line" fails at its narrow width, also on 0.8.2's code.

## 1. What it is, in one minute

A Home Assistant dashboard card, `custom:ha-power-measure-card`, written in TypeScript + Lit and shipped as one
browser file. It draws one or more numeric sensors on a history chart. The user drags across the chart and the
card answers **"what happened over that stretch?"**, per sensor, from the recorder's history (or its statistics
when raw history is gone): **kWh, duration, average power and cost** (flat or time-of-use) for power; a
**volume** for a flow; **average / lowest / highest / change** for a temperature or other level; the
**increase** of a running total such as a kWh meter. Several stretches can be selected at once (they are
added within a series). It replaces Dan's `apexcharts-card` "Energy Balance - AC & Solar" graph and adds the
measuring. (It started life as power-only, hence the repo and card name.)

It is read-only: no backend, no integration, no service calls, nothing written to HA. It uses the card's own
authenticated `hass.callWS`. Removing the dashboard resource restores stock HA exactly.

The original problem, from Dan's real HA (the native more-info history graph zooms when you drag; he wanted
the energy of the dragged span):
[reference/03-selected-interval.png](docs/reference/03-selected-interval.png),
[reference/04-multi-series-context.png](docs/reference/04-multi-series-context.png) (the ancestor of the 4-series
graph), plus [01](docs/reference/01-full-day-history.png) and [02](docs/reference/02-zoomed-history.png).
What it looks like now: [05 multi-series](docs/screenshots/05-multi-series-measured.png),
[07 slide handle and (i)](docs/screenshots/07-handle-and-info.png), [12 compact, expanded](docs/screenshots/12-compact-expanded.png),
[09 compact with a fixed height](docs/screenshots/09-compact-measured.png) (regenerated at 0.8.1; SYNTHETIC data from the demo, not real sensors).

## 2. State of the world (2026-11-22)

| Thing | State |
| --- | --- |
| Live version | **0.8.2**, served by Dan's HA via the stable loader (check with `bash scripts/deploy-ha.sh --check`; rollback `--rollback 0.8.1`). Deployed 2026-11-22. Dan has seen 0.7.0, 0.7.1, 0.8.0 and 0.8.1 on the real HA (his feedback produced 0.7.1, 0.7.2, 0.8.1 and 0.8.2); he has not reported on 0.8.2 yet |
| Resource | one entry: `/local/ha-power-measure/ha-power-measure-loader.js` (module). Confirmed by reading HA's storage on 2026-11-20 |
| "Power Measure" dashboard (`/power-measure`) | holds the card with 4 series (config below); no `tou`, no `kind` (all four are W) |
| Essential dashboard (`/dashboard-mobile/home`) | **has the new card since 2026-11-22** (Task C, run by Claude in Chrome; confirmed read-only from HA's storage): `compact: true`, title, 24 h, the four series, nested in the stack card of section 3. The apexcharts card is gone from it (old YAML: MIGRATING-FROM-APEXCHARTS.md). Dan says he will overhaul this dashboard soon |
| Tests | 286 unit (Vitest) + 147 browser (Playwright) pass; 9 screenshot specs are skipped unless `SCREENSHOTS=1` |
| Verified on the real HA | the single-sensor card (2.01 kWh matched an independent recorder integration); the 4-series card; and since 2026-11-22 Dan has used 0.7.x on his real data (screenshots: the 4 series, bands, typed times, zoom steps, Add up / Compare, narrow layouts) and reports it works. Still unverified live: see section 9 |
| Browser Mod popup replacement | documented, untested (Browser Mod 2.4.1 IS installed on Dan's HA) |

The card on the "Power Measure" dashboard:

```yaml
type: custom:ha-power-measure-card
title: Energy Balance - AC & Solar
hours: 24
refresh_minutes: 1
display_average_minutes: 5
stroke_width: 1
series:
  - { entity: sensor.ac500_dc_input_power,  name: Solar Input,                color: '#f59e0b' }
  - { entity: sensor.ac500_ac_input_power,  name: "Power Draw (Grid -> AC500)", color: '#14b8a6' }
  - { entity: sensor.ac500_ac_output_power, name: Inverter Output,            color: '#10b981' }
  - { entity: sensor.vuetonia_123_1min,     name: Grid Use,                   color: '#7dd3fc' }
```

All four entities report **W**. `sensor.vuetonia_123_1min` is Emporia Vue's whole-house grid channel (Basement,
device "Vuetonia"; the old dashboard export labels it "Grid Use/Grid Draw"); it updates about every 2 minutes.

**Time-of-use for Dan** (not yet added to his dashboard; his HA UI config needs a Dan or Claude-in-Chrome
edit): the Solarseed Peak Shaver uses weekdays-only windows (mid-peak from 07:00, peak 17:00-21:00) and his helper
templates hardcode peak 0.5185, mid 0.2007, off-peak 0.1073 $/kWh; the audit warns the energy rates may have
drifted, so confirm them first. A starting point:

```yaml
tou:
  tiers: { off-peak: { rate: 0.1073 }, mid-peak: { rate: 0.2007 }, peak: { rate: 0.5185 } }
  periods:
    - { tier: peak,     days: weekdays, from: "17:00", to: "21:00" }
    - { tier: mid-peak, days: weekdays, from: "07:00", to: "17:00" }
  holidays: [2026-11-26, 2026-12-25]   # check the utility's list
```
and `cost: true` on the Grid Use series. Do not change the Peak Shaver repo for this: it needs nothing from it.

## 3. Working with Dan

- He wants things done end to end and does not want to be the middleman ("you and Claude in Chrome figure it out").
  Be decisive, verify yourself, report what you could not verify.
- **He hates UI clutter.** Every pixel needs a reason. The 0.3.0 pass was entirely about removing text, boxes and
  buttons. Ask whether something is cruft before adding it.
- He wants **rough estimates, not engineering rigor**: "this isn't publishable science". A simple visible rule
  (the 20% interpolation limit) beats a tuned model. Still never fake precision, and never show 0 for "no data".
- Global rules (from `~/src/AGENTS.md`): **ASCII only in every file you write** (no em/en dashes, curly quotes,
  arrows; use `->`); no "Co-Authored-By: Claude" or "Generated with" lines; do not commit, merge or deploy unless he
  asks; fire `~/src/notify.sh` at real boundaries (long task done, or you need a decision). Commit style:
  `topic: short description`.
- Production caution: his HA is the live home system (batteries, charging planner, TOU metering). Read-only by
  default; see `../docs/home-assistant-setup.md`. For THIS card he authorized install, update and registering its
  resource and dashboard. A new session should state what it will deploy and get a yes first.

- **How he reviews (2026-11-22):** he uses the live card, pastes screenshots and gives design PRINCIPLES, not specs. Read
  them as rules. (1) **Give things up only when you have to, cheapest loss first, scroll last**: he does NOT want things
  to collapse "because it is narrow" (0.7.1 did, he objected); fill the space with hints and let the tooltip carry the
  detail, go to dots, symbols and fewer digits only when that avoids scrolling. (2) **Functional first, then glanceable**;
  design for two series on a small card, not eight. (3) **The display must not jump** when he switches a view (Add up /
  Compare is one table for that reason). (4) Keep it consistent: in Zoom mode left click is the zoom button (a plain click
  zooms back out) and right click is measure; he looked at changing that and said keep it. (5) He said "As always,
  deploy it when you're done": deploy this card after finished work without asking (DEPLOY.md), and say what you deployed.
  (6) **Nothing is said twice** (D16): "if it's on the screen already, it's clutter". No tooltip, note or icon that
  repeats what is visible; check every hover before shipping. (7) **Be brief with him.** He called the long reports
  "so freaking wordy": say what changed and what he must do, in a few lines. (8) Rule 1 covers every row of the card:
  nothing wraps or scrolls before it has been shortened ("fails the compaction heuristic").

## 4. How it works

```
 hass.callWS (read-only)                         pure logic, no DOM / Lit / hass
 history/history_during_period   --> normalize.ts  (seconds vs ms, units -> canonical) --> ValueState[] / MeanBin[]
 recorder/statistics_during_period                                                         |
                                                                                           v
   chart drag (SVG)  --> selection-model.ts (pixels <-> time, gestures, intents) --> TimeRange[] (merged, disjoint)
                                                                               |
        measure.ts, per range, by kind:  rate / level -> pick source --> integrate.ts / integrate-statistics.ts
                                                                  |                       |  (+ gaps.ts interpolation)
                              counter -> counter.ts (cumulative C(t))                     |  tou.ts splits energy by tier
                                                                  v                       v
                                 coverage.ts: QuantityResult (qty, average, extremes, quality, reliable, notes, tiers)
                                 combineResults: the ranges of ONE series added up
                                                                               |
   power-measure-card.ts  <-----------------------------------------+   renders the toolbar, chart, results, (i), cost
```

| File | Job | Pure? |
| --- | --- | --- |
| `src/math/units.ts` | `classifySeries`: rate / level / counter from config, state_class, unit; canonical unit and factor; strict number parsing | yes |
| `src/math/integrate.ts` | sample-and-hold over `[A,B)`: segments, ramps, min / max + gap bookkeeping | yes |
| `src/math/counter.ts` | counters: reset-aware cumulative function, increase over a range, per-tier increase | yes |
| `src/math/tou.ts` | time-of-use: `parseTou`, `splitByTier` (DST-safe), `tierEnergy`, `touCost` | yes |
| `src/math/integrate-statistics.ts` | same for statistics bins (mean x overlap, clipped) | yes |
| `src/math/gaps.ts` | bridge interior holes by linear interpolation; edge holes stay unknown | yes |
| `src/math/cost.ts` | flat-rate cost, rate validation (time-of-use cost is in `tou.ts`) | yes |
| `src/data/types.ts` | `ValueState`, `MeanBin`, `QuantityResult`, ... (all UTC epoch ms, canonical unit) | types |
| `src/data/coverage.ts` | turn an integration (or counter) into a `QuantityResult`: quality, `reliable`, notes; `pickBestResult`; `combineResults` (ranges of one series) | yes |
| `src/data/measure.ts` | per series and range: raw first, then 5-minute, hourly only as a last resort (counters: raw only); `measureRanges`; stale-reply guard | yes (deps injected) |
| `src/data/normalize.ts` | HA wire formats -> canonical (the ONLY place that knows seconds vs ms, `lu`/`lc`) | yes |
| `src/data/ha-history.ts` | the two WebSocket calls (one request for all series), friendly errors | no (network) |
| `src/data/series.ts` | display points: held-value buckets / statistics bins | yes |
| `src/chart/selection-model.ts` | pixel<->time, gestures (measure / zoom / pan intents, resize, slide), range merging, pan and wheel zoom math, zoom history (`pushView` / `popView`), `revealRange`, `clampRange` | yes |
| `src/chart/scales.ts` | axis ticks (zero-anchored or fitted), decimation, nearest point | yes |
| `src/chart/history-chart.ts` | the SVG chart element: lines on up to two axes, bands, tabs, grips, handles, tier strip, tooltip; emits `ranges-changed`, `zoom-selected`, `view-changed` | DOM |
| `src/card/config.ts` | YAML parse + validation (`entity` or `series`, `kind`, `tou`, `compact`, `fixed_height`, `height`) | yes |
| `src/card/power-measure-card.ts` | the HA card: loading, per-series kind and axis, measuring ranges, toolbar, results by kind, (i), cost, refresh timer; compact mode (`_renderStrip`, `_fitStrip`) | DOM |
| `src/card/icons.ts`, `styles.ts` | inline SVG icons, theme-variable CSS | - |
| `src/ui/format.ts` | number/duration/cost formatting; display time zone and DST-safe local<->UTC | yes |
| `loader/ha-power-measure-loader.js` | the one-line stable resource entry | - |
| `dev/` | simulated HA host with synthetic data (`mock-hass.ts`, `synthetic.ts`, `main.ts`) | - |
| `scripts/` | `deploy-ha.sh`, `xcheck-recorder.sh/.py` | - |

### Rules the code lives by (do not break these)

1. **Totals never come from pixels or drawn points.** Math modules import no DOM, Lit or `hass`.
2. **Time is UTC epoch milliseconds, values are in the series' canonical unit** (watts for power, the sensor's
   own unit otherwise), everywhere inside the app. Conversion happens only in `normalize.ts` (history `lu`/`lc`
   are SECONDS, statistics `start`/`end` are MILLISECONDS; `UnitInfo.factor` for units) and display formatting
   in `ui/format.ts`. A seconds/ms slip would be a 1000x error.
3. **Missing is not zero.** `unavailable`/`unknown`/null is "no reading", not 0 W. Interior holes are bridged by
   interpolation and reported; holes at the start or end of the range stay unknown ("partial"); no data at all is
   "unavailable", never 0 kWh. Bridged time over 20% of the range makes the result `reliable: false` (orange (i)).
4. **Series are never summed.** Each series is measured on its own. Solar, grid, inverter and battery flows overlap.
   Several RANGES of one series ARE added (they are merged first so no instant is counted twice, and a range
   with no data counts as unknown time, never zero).
5. **Hourly statistics are a last resort**, used only when raw and 5-minute have no usable data: an hourly mean
   cannot reveal a gap inside its hour.
6. **Source choice never looks at kWh values** (so it cannot drift toward the biggest number).
7. **Selection is stored as time** (a list of merged, disjoint ranges), never pixels, so it survives resize,
   zoom and refresh.
8. **Read-only toward HA**: no service calls, no writes, no second WebSocket, no tokens.
9. **Server versions are immutable** (`ha-power-measure-X.Y.Z.js`); the loader never changes.
10. **Files are ASCII only.** See the gotchas. (A unit such as m-cubed is compared via
    `String.fromCharCode(179)`, never typed.)
11. **Unknown is not zero, for every kind.** A level with no readings is "No data", a counter with no readings
    is "No data", and nothing is ever priced from unknown time.

### Behaviors worth knowing

- Load: up to 48 h, raw history for all series in ONE request, kept for the whole window so every selection is a
  local computation (tested: no extra queries). Beyond 48 h (max 168) it draws from 5-minute statistics and fetches
  raw per selection. A series with no drawable raw data falls back to statistics for display.
- Display: lines are the **held value averaged per time bucket** (1 min, or `display_average_minutes`), so
  change-only sensors (the AC500 ones) stay flat between reports. Holes show as a faint dashed bridge.
- Measure is the default mode (D10): left-drag measures, right-drag zooms, right-click (no drag) zooms back one
  level, middle-drag pans, Ctrl / Cmd / Shift + drag adds a range, Ctrl + wheel zooms, Shift + wheel pans,
  double-click shows everything. In Zoom mode the two buttons swap. Touch follows the toolbar; "+" arms one add.
  Edges are draggable (grips), a handle on top of a wide band slides it, and numbered tabs (2+ ranges) remove their
  range when clicked anywhere. Escape disarms "+" then clears. The zoom-out icon steps back through a zoom history (D14).
- The "enter times" panel is the same selection as the bands (D14): a Start / End pair per range, live both ways,
  no button; a typed range that is off screen brings the view along.
- Results: with 2+ ranges an **Add up / Compare** toggle sits in the header (Compare reads `QuantityResult.parts`;
  a row per range for one series; for several series ONE table, Add up = one "All" column group, Compare = a group per
  range, D14). The panel is as wide as its table. If it does not fit the card, `_fitTable` gives things up cheapest
  first and stops as soon as it fits (shorter heads, names cut to the room left, short range times, snug type, unit
  in the head, fewer digits, and last dots and pills); it scrolls only when even all of that is not enough. Nothing is shown until something is selected. One series -> big metrics (by kind: energy / volume /
  increase + duration + average + cost; or average / lowest / highest / change for a level); several -> a table
  (a Total column only if some series has a total). Everything noteworthy lives in a single **(i)** per result
  (hover, focus or tap to pin; Escape closes): source, each range, extremes, per-tier cost, filled gaps. It is
  orange only when the estimate is rough.
- Axes: at most two value axes (one per canonical unit); a rate axis starts at zero, a level / counter axis fits
  its data. A third unit is reported as a problem on that series.
- Compact mode (`compact: true`, D15): idle it is 184 px (chart 168 px + 16, three sections-grid rows); no title row
  (a configured title sits small above the plot); the toolbar is hidden (opacity 0, no pointer events, still
  focusable) until hover, focus-within or a tap (`_engaged`, cleared by a press outside), and stays up while anything
  is selected, zoomed or open. **A selection opens the normal result panel under the chart (the card grows), since
  0.8.1.** With `fixed_height: true` the card never grows: the result is `_renderStrip`, one line over the time axis
  (the chart drops its time labels meanwhile, `timeLabels`), a dot + name + figure per series with the rest in
  tooltips; `_fitStrip` gives things up in levels 0-5 (`data-fit` on `.strip .line`); no Add up / Compare there.
  `height` (px) sets the chart height in either mode.
- Auto refresh (`refresh_minutes`, default 5): slides the window forward, but never while a selection or zoom is on
  screen, never while the tab is hidden; a failed first load is retried on the timer.
- Stale replies are discarded with generation counters (`createLatestGuard`).

## 5. Configuration

See [README.md](README.md) for the full YAML reference (`entity:` single form, `series:` form with `kind` and
`cost`, `hours`, `cost_per_kwh` or `tou`, `currency`, `default_mode`, `refresh_minutes`,
`display_average_minutes`, `stroke_width`, `compact`, `fixed_height`, `height`, `debug`).
`debug: true` shows a JSON drawer: version, loaded rows, and per series the exact UTC selection, chosen source,
covered/filled/unfilled seconds, `reliable`, and the gaps. Use it with `scripts/xcheck-recorder.sh`.

## 6. Deploying

All of it is in [docs/DEPLOY.md](docs/DEPLOY.md). Short form: bump the version in **both** `package.json` and
`src/version.ts` (and the `"version"` string asserted in `tests/browser/measure.spec.ts`), run
`npm run typecheck && npm test && npm run test:e2e`, then `bash scripts/deploy-ha.sh --deploy`
(checks, builds, pushes via the Proxmox guest agent, verifies hashes over HTTP, no-op if already deployed).
`--rollback X.Y.Z` restores an archived version. The loader means Dan just reloads the dashboard.

## 7. Developing and testing

```bash
npm ci                 # Node 24 / npm 11 were used; any current LTS should work
npm run dev            # demo at http://localhost:5199 with synthetic data (scenarios, see README)
npm run typecheck      # tsc (TypeScript 7), strict + noUncheckedIndexedAccess
npm test               # 286 unit tests, ~3 s
npm run build          # -> dist/ha-power-measure.js (~125 kB), one ES module, no runtime CDN
npm run test:e2e       # 147 browser tests (+9 skipped screenshot specs), uses the installed Edge; PW_CHANNEL=chrome
node scripts/fit-sweep.mjs   # (with `npm run dev` running) how the result table fits the card at 9 widths; see D14
SCREENSHOTS=1 npm run test:e2e -- screenshots   # regenerate docs/screenshots (synthetic data)
```

Test layers: `tests/math` (truth table from the original brief, edge cases, gaps, `tou`, `counter`, unit kinds),
`tests/data` (wire-format normalization with mocked `callWS`, source policy, stale guard, combining ranges,
levels / flows), `tests/chart` and `tests/card` (selection model, multi-range, scales, formatting, config),
`tests/browser` (real-browser behavior against the demo: `measure.spec.ts` single sensor, `multi.spec.ts` four
series + edges + refresh, `ranges.spec.ts` several ranges / buttons / pan / wheel, `tou.spec.ts`,
`kinds.spec.ts` levels / flows / counters / two axes, `ui.spec.ts` clutter / handle / (i) / drawing,
`compact.spec.ts` compact mode (toolbar by hover / keyboard / tap, the expanding result, and with `fixed_height` the
constant height and the one-line result and its fit),
`loader.spec.ts`; `gestures.ts` has the shared mouse helpers). Browser tests compare displayed numbers with an
independent plain-loop calculation (`dev/synthetic.ts` `expectedKwh`, and loops inside the specs), not with the
app's own code. Time-of-use specs compute tiers with `Intl` in the demo's zone, independent of `tou.ts`.

The demo mock (`dev/mock-hass.ts`) serves the real wire formats (seconds `lu`, ms statistics with min / max for
levels, a start-time anchor row, change-only sensors, a gap scenario, temperature / flow / kWh counters including
a daily meter that resets at local midnight) so normalization is exercised end to end.

## 8. Gotchas and lessons (these cost time once; they will again)

Tooling (this workstation: Windows 11, the Bash tool is Git Bash):
- **`\uXXXX` escapes typed into tool input become real Unicode characters** before reaching the file, silently
  breaking the ASCII-only rule. Build escapes with `chr(92)` in a Python script instead. Check with a Python scan
  (`any(ord(c) > 127 ...)`). **`grep -P` fails in Git Bash** ("supports only unibyte and UTF-8 locales") and, with
  stderr hidden, looks like a clean pass.
- A very large Bash heredoc failed ("unexpected EOF"). Write the script to a file with the Write tool, then run it.
- The Write tool refuses to overwrite a file you changed since you last Read it: Read a few lines first.
- **vitest fails every test ("Vitest failed to find the current suite") when run from a `/c/...` cwd in Git Bash**
  (it loads two copies of itself because of drive-letter case). Run `cd "$(pwd -W)"` first, or use PowerShell.
  `scripts/deploy-ha.sh` runs the unit tests too, so do the same before deploying.
- Playwright: run ONE invocation at a time. Two runs share `test-results/` and port 5199 and fail with ENOENT trace
  errors (a leftover background run caused exactly that).
- Lit components use `static properties` + `declare` fields, no decorators (D7 in DECISIONS.md).
- (2026-11-22) A big Bash heredoc that carries a Python or TypeScript patch fails with "unexpected EOF"; write the patch
  to a file with the Write tool and run it. Patch scripts that assert `s.count(old) == 1` before replacing are worth it:
  they fail loudly instead of patching the wrong place.
- (2026-11-22) A dev server left running on port 5199 (`npm run dev`) is reused by Playwright (`reuseExistingServer`) and by
  `fit-sweep.mjs`; kill it by port when done: `netstat -ano | grep :5199`, then `taskkill //PID <pid> //F`. Do not run two
  Playwright invocations at once, and do not edit `src/` while a run is in progress (Vite hot reload makes tests flaky).
- (2026-11-22) A `<button>` that is a flex item does NOT shrink below its content, whatever `min-width` its children
  have, and with `min-width: 0` on it the content overflows it instead (and `scrollWidth` of the line does not show
  that). So nothing in the compact result line is left to flexbox: everything is `flex: none`, the card measures the
  missing pixels and sets `--nm-cap` (`_fitStrip`).
- (2026-11-22) A throwaway Playwright script must live inside the project (for example in the git-ignored
  `test-results/`) to resolve `playwright-core`; look at the result with the Read tool on the PNG. That is how compact
  mode was checked by eye at five widths before the specs were written.
- (2026-11-22) The result table keeps EVERY variant of a head, cell and name in the DOM and CSS shows one
  (`.h-f/.h-s/.h-t`, `.n/.n-b/.u`, `.rt-f/.rt-s`, `.nm`), so `textContent`-based assertions see all of them. Playwright:
  use `toHaveText(..., { useInnerText: true })`, read `innerText()`, and prefer `table.ranges[data-fit]` to see what the card
  gave up. Nothing in the fit may read `textContent`.

Home Assistant:
- `/local/` is cached for 31 days: ship through the loader, never rely on `?v=` bumps.
- The first history row is HA's synthetic start-time anchor (`include_start_time_state`); `lu` may be absent and
  `lc` present instead (they are equal then).
- HA statistics `mean` is time-weighted; HA does not say how many samples fed a bin, so a partly empty 5-minute bin
  still counts as covered (stats can overstate coverage slightly versus raw). Documented in DATA-SEMANTICS.md.
- Display time zone follows the user's profile (`hass.locale.time_zone` local vs server); `localInputToUtcMs`
  handles DST gaps and the repeated fall-back hour.
- The guest agent runs on the HAOS HOST; `qm guest exec` returns JSON; sed patterns with backslashes are mangled.
- Do not edit `.storage/lovelace*` while HA runs; there is no API credential for agents.
- Claude in Chrome cannot be messaged from a CLI session; use pasted prompts (HA-UI-TASKS.md).
- Noticed, not acted on: the HAOS data partition was 90% full (3 GB free) on 2026-11-19. Tell Dan.

## 9. Verified vs not verified on the real HA

Verified (by the author, directly): the bundle is served byte-identical (each deploy compares sha256 on the host and
over HTTP; last: 0.8.2); the resource, dashboard and card config exist (read from HA storage on 2026-11-20); the AC500
sensors report W; an independent read-only integration of the recorder for `sensor.vuetonia_123_1min` matched the card
(2.0096-2.0432 kWh vs the card's 2.01; raw = HA 5-minute statistics = 2.0578 for 3:00-3:55; HA hourly mean x 1 h =
raw hour integral). See [docs/VALIDATION.md](docs/VALIDATION.md).

Seen by Dan on his real HA and reported working (2026-11-20 and 2026-11-22, version 0.2.0 then 0.7.0 / 0.7.1, via his
screenshots; not checked step by step): the 4-series "Energy Balance - AC & Solar" card on real data (Solar Input, Power
Draw Grid -> AC500, Inverter Output, Grid Use), measuring (e.g. 19.28 kWh over 12:54 AM - 5:48 AM), a band with grips and a
slide handle, typed times following the bands, several ranges with numbered tabs, zoom steps, Add up / Compare, and the
narrow-card fit. His numbers looked plausible to him; they have not been cross-checked against the recorder since 0.2.

NOT verified live: the `recorder/statistics_during_period` WebSocket reply shape (numbers were validated from the DB, not
the wire format; 0.6 also asks for `min` and `max`); the real `state_class` / unit attributes of his other sensors (utility
meters, temperatures); time-of-use (not configured on his card); levels / flows / counters on real sensors; a non-admin
user; a phone or the Companion app (touch path: the toolbar mode and the "+" button); Browser Mod; the real WebSocket
round trip time of the history request (0.7.x shows it with `debug: true`; Dan has not sent the numbers yet);
compact mode: Dan's screenshot of 0.8.0 on the Essential tile (2026-11-22) shows it rendering on real data inside the
stack card with the one-line result ("7 h 43 min", four dots with kWh), and Claude in Chrome reported the chip and (i)
tooltips working there; his screenshots of 0.8.1 show the expanding panel working on the real tile. NOT checked:
touch on the real phone (LIVE-CHECK.md step 8b). **Open: in his 0.8.1 Compare screenshot the table had a horizontal
scrollbar while names were only cut (the fit thought it fit). Not reproducible in the demo at any width, scale or
scrollbar setting; 0.8.2 hardens the fit (no 1 px tolerance, layout pixels only, a re-check when the table resizes).
Ask him whether Compare still scrolls; if it does, get the card width and `data-fit` from him (`debug: true`).**

## 10. Open items, in order

The detailed briefs (what to build, where, how to know it is done, what to ask Dan) and a "Start here" for a new agent are
in [docs/NEXT.md](docs/NEXT.md); the step-by-step live check is [docs/LIVE-CHECK.md](docs/LIVE-CHECK.md). The short form:

1. **Asked on 2026-11-22, no answer yet when 0.8.0 shipped:** the `loadTimingMs` numbers from `debug: true` (decides
   whether progressive loading is worth building, NEXT.md 4b), the time-of-use rates / holidays (NEXT.md 2), and what he
   noticed in 0.7.2. Read his answer first; fix what he found before new work.
2. **The card is on the Essential dashboard (Task C done, confirmed from storage) and compact mode expands on a
   selection since 0.8.1**, which is what Dan asked for after seeing 0.8.0 there. 0.8.2 removed the tooltip noise he
   listed (D16) and keeps the panel's head on one line. Ask whether Compare still shows a scrollbar on the tile. He will overhaul that dashboard soon: `fixed_height: true` and `height:` are there if a tile must stay small.
3. Time-of-use on the card (Task D) once the rates are confirmed.
4. Finish the live check (LIVE-CHECK.md steps 4-9): statistics shape, other sensor kinds, non-admin, phone.
5. Progressive loading, only if the timing numbers justify it (NEXT.md 4b). Then the visual editor, then a repo of its own.
6. Small open design points from Dan: for ONE series with several ranges, Add up shows big tiles and Compare shows a table, so
   that switch still jumps (multi-series is one table and does not); symbols / other levers for tight tables are in
   reserve (D14).

## 11. Backlog and ideas (not commitments; ask Dan)

Done since the first handoff: Measure default and gestures, several ranges, time-of-use cost, other kinds of
sensor, two axes. Still open:

- **Visual card editor** (`getConfigElement` with `ha-form`): worth building now that the config has `series`,
  `kind` and `tou`; keep the `tou` schedule as a code field (a schedule painter is not worth it) and a better stub
  config. Then HACS / Marketplace packaging (own repo, `hacs.json`, release assets) and a JSON schema for YAML
  editors.
- Compact mode extras, only if Dan asks: a legend, filling a taller grid cell, Compare in the `fixed_height` form.
- Series legend chips (show / hide a series; measure only the visible ones).
- Copy / share a result; export CSV of the selected ranges.
- Pan by touch; keyboard nudging of band edges; a keyboard way to add and remove ranges.
- Counters: a statistics-based fallback (`sum` / `change`) for ranges older than raw retention; draw the rate of
  increase instead of the raw total.
- Prices from a rate sensor's history (`rate_entity`) and fixed monthly charges (explicitly not in the energy
  cost); a seasons / holidays calendar compatible with the sibling `solarseed-tou-metering` YAML contract.
- Pin a reference band and compare two windows; signed / net views with an explicit sign convention (battery
  charge / discharge); more than two axes; smooth curves.

## 12. Origin, and how it differs from the original brief

Dan first asked for "a measuring thing in HA". A long agent brief (now deleted; distilled here) specified: a custom
Lovelace card, TypeScript + Lit, history from `hass.callWS` (no backend), correct integration from real data
(not pixels), visible coverage/quality warnings, Zoom default + Measure mode, one sensor in v1, optional Browser
Mod popup replacement, and explicit non-goals (no Python integration, no HA core fork or monkey patch, no recorder
writes, no multi-sensor sums, no HACS/store work). Its reference test values live on in `tests/math/truth-table.test.ts`.

The folder `ha-power-measure-handoff/` that held that brief was deleted on 2026-11-20 once this project was complete (its four screenshots live on in `docs/reference/`). The repo-level audit (`../docs/home-assistant-audit-2026-11-19.md`) still says that folder was excluded from its review; that is just a dated record.

What changed and why (details in [docs/DECISIONS.md](docs/DECISIONS.md)): the suggested chart package
`ha-better-history` was rejected (its drag pans; handlers private in a 3,854-line file) in favor of a small
self-owned SVG chart (D2); "one sensor" became "several, measured separately" so the card can replace the
apexcharts graph (D8); the install uses a stable loader because of HA's 31-day cache; coverage became "interpolate
interior holes, flag rough" after live feedback (D9); the acceptance scenario (3:00-3:55 AM of 2026-11-19 on
`sensor.vuetonia_123_1min`, expected "around 1.9-2.0 kWh") measured 2.01 in the card and 2.06 over exactly
3:00-3:55 from the recorder.

## 13. Documentation map

| Doc | For |
| --- | --- |
| [README.md](README.md) | what it is, YAML reference, commands |
| **HANDOFF.md** (this) | state, architecture, rules, gotchas, open items |
| [docs/NEXT.md](docs/NEXT.md) | what to do next, in order, with enough detail to start |
| [docs/LIVE-CHECK.md](docs/LIVE-CHECK.md) | the 15 minute checklist that proves 0.6.0 on the real HA |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Dan's environment and the deploy/rollback scripts |
| [docs/HA-UI-TASKS.md](docs/HA-UI-TASKS.md) | doing UI-only changes through Claude in Chrome; the pending prompt |
| [CHANGELOG.md](CHANGELOG.md) | what changed in each version |
| [docs/DATA-SEMANTICS.md](docs/DATA-SEMANTICS.md) | the exact calculation rules (kinds, counters, ranges, time-of-use) |
| [docs/DECISIONS.md](docs/DECISIONS.md) | why things are the way they are (D1-D16) |
| [docs/VALIDATION.md](docs/VALIDATION.md) | what has been verified, and how |
| [docs/INSTALL-HA.md](docs/INSTALL-HA.md) | generic install steps for any HA |
| [docs/MIGRATING-FROM-APEXCHARTS.md](docs/MIGRATING-FROM-APEXCHARTS.md) | the old card's YAML (rollback) and the mapping |
| [docs/BROWSER-MOD.md](docs/BROWSER-MOD.md) | optional popup replacement (untested) |
| [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md) | pinned versions, upstream examined |
| `../docs/home-assistant-setup.md`, `../docs/home-assistant-audit-2026-11-19.md` | the HA instance itself (repo level) |

Upstream references (from the original brief; not re-checked since): HA custom card contract
<https://contributors.home-assistant.io/frontend/custom-ui/card/>, resources
<https://contributors.home-assistant.io/frontend/custom-ui/resources/>, recorder WebSocket API
<https://github.com/home-assistant/core/blob/dev/homeassistant/components/recorder/websocket_api.py>, frontend history
adapter <https://github.com/home-assistant/frontend/blob/dev/src/data/history.ts>, statistics semantics
<https://contributors.home-assistant.io/data/reference/statistics/>, Browser Mod popup-card
<https://github.com/thomasloven/hass-browser_mod/blob/master/documentation/dashboard-cards.md>.

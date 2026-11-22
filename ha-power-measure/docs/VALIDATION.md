# Validation

What has been checked, by whom, and how. Three tiers of evidence, strongest last to first:

- **B. Observed directly** on the live system by the author (host access, no HA login).
- **C. Reported** by Claude in Chrome or seen in Dan's screenshots.
- **A. Automated** tests against the synthetic demo (this proves the code does what we meant, not that HA behaves
  the way we assumed).

Section D is what is still open. Status as of 2026-11-21, version 0.6.0. Everything added in 0.3 - 0.6 is tier A
only (automated); nobody has looked at it on the real HA yet. [LIVE-CHECK.md](LIVE-CHECK.md) is the step-by-step
way to move those items from A to C.

## A. Automated (synthetic data; `npm test`, `npm run test:e2e`)

- Math: the original brief's truth table and edge cases to 1e-9 (`tests/math/truth-table.test.ts`,
  `edge-cases.test.ts`), plus gap interpolation and the reliable flag (`gaps.test.ts`).
- HA wire formats with fixtures in the real shapes (seconds `lu`, `lc` instead of `lu`, ms statistics, ISO
  non-compact form); the exact WebSocket requests are asserted against a mocked `callWS` (`tests/data`).
- Source policy: raw first, 5-minute next, hourly only as a last resort; a mostly interpolated raw result does not
  stop the search; stale replies are dropped.
- Pure UI logic: pixel<->time, drag / edge-resize / slide gestures, scales and decimation, time-zone and DST
  conversion (America/Los_Angeles and Europe/Berlin), config validation, held-value display points.
- 0.4 - 0.6 (267 unit + 93 browser tests in all): counters (reset-aware, utility meter shape, closing reading),
  time-of-use (tier split, DST, midnight crossing, holidays, counters at boundaries), unit kinds, combining several
  ranges, gesture intents, two value axes. The browser specs (`ranges`, `tou`, `kinds`) compare the displayed
  numbers with plain loops written inside the spec (tiers via `Intl`), not with the app's own code.
- Real-browser behavior against the demo (`tests/browser`): drag-to-zoom (right button; the card opens in Measure
  since 0.4); Measure gives kWh equal
  to an independent plain-loop calculation (per series, four series); reversed drag identical; click measures
  nothing; Esc; measuring while zoomed uses real times; selection survives resize; one history request for all
  series and none per selection; typed times; kW conversion; gap / statistics-only / no-data / bad-unit scenarios;
  cost only with a valid rate; no result box until selected; icon-only toolbar; the Zoom icon becomes reset and the
  toolbar never moves; edge drag and slide handle; (i) tooltip placement on a phone; auto refresh that pauses for a
  selection or zoom and stops when the card is removed; the stable loader (with a stub bundle); dark and light
  contrast above 4.5:1; phone width without horizontal overflow.

## B. Observed directly on the live HA (by the author, 2026-11-19 / 2026-11-20)

All read-only, from the Proxmox node through the guest agent; no HA login. Reproduce with `scripts/deploy-ha.sh
--check` and `scripts/xcheck-recorder.sh` (see DEPLOY.md).

- The bundle, the versioned archive and the loader are served by HA byte-identical to the local build (sha256).
- HA's storage shows exactly one new resource (`/local/ha-power-measure/ha-power-measure-loader.js`, module), the
  "Power Measure" dashboard (`/power-measure`) holding the 4-series card, and the Essential dashboard still holding
  the original apexcharts card.
- The four configured entities (`sensor.ac500_dc_input_power`, `sensor.ac500_ac_input_power`,
  `sensor.ac500_ac_output_power`, `sensor.vuetonia_123_1min`) all report **W** and have statistics.
- Independent integration of the recorder for `sensor.vuetonia_123_1min`, written without any code from the card:

| Question | Result |
| --- | --- |
| Card's reading, about 3:02 to 3:57 AM on 2026-11-19 | 2.01 kWh (reported) |
| Independent sweep: start 3:02:00-3:03:00, length 54.0-54.5 min | 2.0096 to 2.0432 kWh |
| 3:00 to 3:55 from raw rows | 2.0578 kWh |
| Same range from HA's 5-minute statistics (11 bins) | 2.0578 kWh (identical) |
| 3:00 to 4:00 from raw rows | 2.0644 kWh |
| Same hour from HA's hourly mean (2064.38 W x 1 h) | 2.0644 kWh (identical) |

  The card's number is inside the independent range for its edges. The sample-and-hold convention reproduces
  Home Assistant's own time-weighted statistics exactly, so the statistics fallback means the same thing as the raw
  path. The sensor updates about every 2 minutes (median gap 120 s, range 59.8-121.1 s). The generalized script
  (`xcheck-recorder.sh`) reproduces 2.0578 (raw and 5-minute) for 3:00-3:55 and 1.8924 for the hourly mean clipped to
  that range.
- This also validates the seconds-vs-milliseconds handling end to end: the card and the database agree to within the
  drag's edge error, where a unit slip would have been about 1000x.

## C. Reported (Claude in Chrome, Dan's screenshots)

- First live run (version 0.1.x): card renders on the new dashboard; the 3 AM measure read 2.01 kWh / 2.23 kW /
  "Recorder history, full coverage"; the chart was narrow (about 3.6 minutes per pixel in HA's sections layout), so
  the drag landed 2 minutes late at each end.
- Second run: with the resource switched to the loader the card renders, the loader fetches
  `ha-power-measure.js?t=<timestamp>`, the live value shows one decimal, and the zoom reset no longer moves the header.
- Dan's screenshots of version 0.2.0 on the live card: four series drawn, shared tooltip, a measured band with edge
  grips, the results table. They also exposed two defects, both fixed in 0.3.0: three series showing
  "Incomplete history: 100% covered" in orange (a rounding/wording bug on a tiny sensor blip) and long diagonal
  lines for change-only sensors.

## D. Not yet verified (checklist for whoever continues)

Do these in [LIVE-CHECK.md](LIVE-CHECK.md); it has the exact steps and what to expect.

1. **0.3 - 0.6 on the real HA** (a 10 minute look with Dan, or Claude in Chrome): icon toolbar; no empty result
   box; (i) text on hover and tap; the blip case gone with real AC500 data; flat lines for change-only sensors;
   Measure as the default; left-drag measures and right-drag zooms; Ctrl-drag adds a range; the "+" button; numbered
   tabs; Shift + wheel / middle-drag pan; Ctrl + wheel zoom; double-click reset.
2. **Time-of-use on real data**: add the `tou:` block (HANDOFF.md section 2), compare the card's cost with the
   per-tier lines in the (i), and sanity-check one tier by hand (kWh x rate). Confirm the rates themselves.
3. **Other kinds on real sensors**: the real `state_class` and unit of a temperature, a kWh meter and a
   "today" utility meter; a selection across local midnight on the daily meter (the reset must not read as a
   negative or a huge jump).
4. **The statistics WebSocket reply** `recorder/statistics_during_period` (`{ start, end, mean, min, max }`, ms):
   the numbers are validated from the database, the wire shape is not (0.6 also asks for `min` and `max`).
   The card's longest window (168 h) is shorter than the default 10 day raw retention, so the way to exercise the
   reply is `hours: 96` (above 48 h the lines are DRAWN from 5-minute statistics): a drawn chart means the shape
   parses. Add a temperature series to check `min` / `max`. With `debug: true`, compare a measurement with
   `xcheck-recorder.sh`. The measuring fallback to statistics (raw history empty) is covered by the demo's
   `statsonly` scenario only.
5. A **non-admin** HA user; an entity with **no statistics** (no `state_class`); a kW sensor on the real HA.
6. **Phone / Companion app / touch**: the toolbar mode, the "+" button, tap-to-pin (i), layout at 360 px.
7. Network reconnect, fullscreen, switching browser tabs while the auto refresh runs.
8. The **Essential tile** after replacing the apexcharts card: fit, height, whether the toolbar is wanted there.
9. **Browser Mod 2.4.1** popup replacement (BROWSER-MOD.md): not exercised at all.

Check the relevant items before relying on a number for a decision.

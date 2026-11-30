# What to do next

Written 2026-11-21 after 0.6.0, rewritten 2026-11-22 after 0.7.2, updated the same day after 0.8.0 to 0.8.2 for the next agent (or Dan). [HANDOFF.md](../HANDOFF.md)
says how the project works; this file says what to do with it, in order, with enough detail to start without re-deriving
anything. Do the items in order unless Dan says otherwise: each one makes the next one safer.

Standing rules for every item: Dan decides what ships. **Deploying THIS card (`bash scripts/deploy-ha.sh --deploy`, no
restart, no disturbance of HA) is authorized: Dan said on 2026-11-22 "As always, deploy it when you're done"**, so deploy
after each finished piece and tell him what went out (rollback command included). Commit only when he asks; **never push**:
the remote is public and the docs name his LAN hosts. ASCII only in every file; no Claude attribution in commits; the Peak
Shaver repo is never edited from here (see the bottom of this file); fire `~/src/notify.sh` when a long task finishes or you
need a decision.

## Start here (for the next agent)

**State.** Version 0.8.2 (compact mode D15, nothing said twice D16) is built, tested (286 unit + 147 browser) and LIVE on Dan's HA through the
stable loader; 0.8.0 to 0.8.2 are in the working tree, NOT committed (0.7.2 is the last commit on `main`, local only;
commit when Dan asks). The card is on his "Power Measure" dashboard (4 series, full card) AND, since 2026-11-22, on his
Essential dashboard in place of the apexcharts graph (`compact: true`; Task C done, confirmed from HA's storage). Dan
saw 0.8.0 there and asked for the compact card to expand like the full one; 0.8.1 does that (the one-line, never-grows
form is now `fixed_height: true`). He then listed tooltip noise and a wrapping head in 0.8.1; 0.8.2 fixes those (D16:
read it before adding any text or tooltip). He has not reported on 0.8.2 yet, and plans to overhaul that dashboard soon.
Be brief with him (HANDOFF section 3, rule 7).

**Waiting on Dan (asked 2026-11-22, still open):** the `loadTimingMs` block, the time-of-use rates and holidays, what he
noticed in 0.7.2, and whether the Compare table still shows a scrollbar on the Essential tile (HANDOFF section 9).

**Orientation (10 minutes).**
1. `git log --oneline -5`, then read [HANDOFF.md](../HANDOFF.md) sections 1 to 4 and [DECISIONS.md](DECISIONS.md) D14 (how
   times, bands, zoom steps, Add up / Compare and the table fit work and why). Dan's design principles are in HANDOFF section 3.
2. `cd ha-power-measure && cd "$(pwd -W)"` (Git Bash on Windows needs the Windows-form path or vitest fails), `npm ci`,
   `npm test`, `npm run test:e2e` (one Playwright run at a time).
3. `bash scripts/deploy-ha.sh --check`: it should say 0.8.2 is what HA serves. `npm run dev` gives the demo on
   http://localhost:5199 (scenarios in the README); `node scripts/fit-sweep.mjs` shows the table fit at nine widths.
4. Read the "Gotchas" in HANDOFF section 8 (ASCII-only escapes, big heredocs, Playwright and port 5199).

**How a change reaches Dan.** Edit in `src/`, bump the version in `package.json`, `src/version.ts` and the `"version"`
string in `tests/browser/measure.spec.ts`, run typecheck + unit + browser tests, `bash scripts/deploy-ha.sh --deploy`
(tests, build, push through the Proxmox guest agent, verify hashes over HTTP), add a CHANGELOG entry, tell Dan to reload
the dashboard. The loader makes that enough: no resource edit, no HA restart. Rollback: `--rollback X.Y.Z`.

**How the dashboard changes.** The card's YAML (title, series, `tou:`, `compact:` once built) lives in HA's UI storage
and agents have no credential: do not touch `.storage/lovelace*`. Use [HA-UI-TASKS.md](HA-UI-TASKS.md): a prompt for Claude
in Chrome that Dan pastes (Task C: replace the apexcharts card on Essential; Task D: add time-of-use). It saves the old
YAML into its report first, which is the rollback.

**Order of work.**
1. Read what Dan answered (asked 2026-11-22): (a) the `loadTimingMs` block from `debug: true` (request time vs the card's
   own work; it decides item 4b), (b) the time-of-use rates and holidays (item 2), (c) what he noticed in 0.7.2, (d) what
   he thinks of 0.8.2 on the Essential tile. He gives feedback as screenshots; fix what he finds first.
2. Compact mode and the Essential swap: DONE (0.8.2 live, Task C confirmed from storage). Tune what he asks for
   (`height`, `fixed_height`; the one-line levels are in `_fitStrip`).
3. Time-of-use (item 2) once he confirms the rates.
4. Finish the live check (item 1), progressive loading only if his numbers call for it (4b), then the editor and the repo.

**Open feedback and decisions from Dan (2026-11-22).** Zoom mode stays as is (left click = zoom, plain click zooms back out;
right click = measure). The table must give up as little as possible to fit and scroll only as a last resort (D14; the
costs and name minimums are constants next to `_fitTable`). One series with several ranges still uses tiles for Add up and a
table for Compare: not yet unified. The idea list for tight tables (symbols, fewer digits, units in the head) is partly
built (units in the head, tiny heads, fewer digits): see D14 for what is not.

## 1. Finish the live check (about 15 minutes with Dan; steps 1-3 of LIVE-CHECK.md were effectively done by him on 0.7.x)

Why: Dan has used the gestures, several ranges, zoom steps, Add up / Compare and the narrow layouts on his real 4-series card and
reports them working, but not item by item, and nothing about other sensor kinds, time-of-use, the statistics reply, a
non-admin user or a phone has been checked live. Real sensors may carry a unit or `state_class` the demo never had, the
statistics reply has never been read from a real HA with `min` / `max`, and the TOU rates are unconfirmed.

How: [LIVE-CHECK.md](LIVE-CHECK.md), step by step, with the expected result of each. Dan can do it, or you can give
Claude in Chrome the steps (it can drag and read; use the pattern in [HA-UI-TASKS.md](HA-UI-TASKS.md)).

Done when: every step is marked worked / did not, the real units and `state_class` of any added sensor are recorded
in HANDOFF.md section 9, and the "NOT verified live" paragraph and the README status table are updated. Fix anything
that did not work before moving on; a bug found here beats a bug found on the Essential tile.

## 2. Put time-of-use on Dan's card (needs Dan's yes on the rates)

State: the `tou:` block and `cost: true` on Grid Use are NOT on the dashboard; the card's config lives in HA's UI
storage, which agents must not edit (no credential, and `.storage/lovelace*` must not be touched while HA runs).

Do: [HA-UI-TASKS.md](HA-UI-TASKS.md) Task D (a prepared Claude in Chrome prompt). Before running it:

- Confirm the three rates with Dan. They are 0.5185 / 0.2007 / 0.1073 $/kWh from his helper templates, and the audit
  (`../../docs/home-assistant-audit-2026-11-19.md`) says the energy rates may have drifted. Ask whether the
  Johnny Solarseed calculator's effective rates (adders and taxes included) are the right numbers: `rate` is the
  all-in $/kWh per tier.
- Confirm the holiday list (the sample dates are placeholders) and whether weekends are all off-peak.
- The windows must match what the Solarseed Peak Shaver uses: weekdays only, mid-peak from 07:00, peak 17:00 to
  21:00. They are in the repo at `C:\Users\fubar\src\_project-solar\solarseed-peak-shaver` (read only).

Verify: LIVE-CHECK.md step 6.

## 3. Replace the apexcharts card on Essential (Dan's real goal): DONE 2026-11-22

State: the Essential dashboard (`/dashboard-mobile/home`) now has `custom:ha-power-measure-card` with `compact: true`
where the apexcharts "Energy Balance - AC & Solar" graph was, nested inside a stack card in section 3 (confirmed from
HA's storage). `compact: true` makes it a plain 184 px graph until it is touched; a selection opens the full result
under it (0.8.1, at Dan's request after 0.8.0's one-line result); `fixed_height: true` brings the one-line, never-grows
form back. See D15, the README section "Compact mode", `tests/browser/compact.spec.ts` and screenshots 08-12.
Open: Dan's verdict on 0.8.1; he will overhaul that dashboard soon, so expect layout questions (`height:` and
`fixed_height:` are YAML, no release needed). Unverified: tooltips opening upward next to a card above (HANDOFF 9).

The original brief, kept for reference (all of it is built):

- A `compact: true` option in `config.ts` (a `ResolvedConfig` field, default false; add it to the README options
  table and to `tests/card/config.test.ts`).
- When compact: no title row; the toolbar appears on hover / focus / tap (CSS in `styles.ts`; it must stay
  keyboard reachable and must not move the fixed buttons, see D10); the result is an overlay or a one-line strip that
  appears only after a selection and never reflows the page; the chart height is the `_height` getter in
  `history-chart.ts` (210 px under 480 px wide, else 270 px): make it a prop with a smaller compact value, such as
  160 px. `getCardSize()` / `getGridOptions()` in `power-measure-card.ts` (lines 168-176) report rows for the
  sections layout; keep `columns: "full"` and give compact a fixed `rows`.
- Rule from Dan: no new clutter. The compact card must look like a plain graph until you touch it.
- Tests: a browser spec in `tests/browser/ui.spec.ts` style (the card's height does not change when a selection is
  made; the toolbar is reachable by keyboard; phone width has no horizontal overflow) and a screenshot.

Then swap, using [HA-UI-TASKS.md](HA-UI-TASKS.md) Task C (prompt ready, includes `compact: true`). Dan can look at
the tile on the test dashboard first (add `compact: true` to the "Power Measure" card). The old YAML is in [MIGRATING-FROM-APEXCHARTS.md](MIGRATING-FROM-APEXCHARTS.md)
and the prompt makes Claude in Chrome copy it into its report before replacing anything: that is the rollback.

Done when: the Essential tile shows the new card, Dan has measured something on it, and the old YAML is kept.

## 4. Visual card editor

Why: the config now has `series`, `kind`, `cost`, `tou`, `currency`, so hand-typed YAML is the main friction for
anyone but Dan.

Design: `static getConfigElement()` returning a small Lit element that renders HA's `ha-form` with a schema, firing
`config-changed`. Mirror `parseConfig` in `config.ts` (do not duplicate its rules: call it for validation and show its
message). Fields: title, hours, default_mode, currency, flat rate; a series list (entity picker, name, color, cost,
kind select). Keep `tou` as a YAML / code field (a schedule painter is not worth building: Dan wants rough tools, not
engineering). Improve `getStubConfig(hass)` (line 151 of `power-measure-card.ts`) so "add card" in the picker gives
a working card with the first power sensor found.

Known unknown: `ha-form` and the entity picker are HA frontend internals and change between releases. Test on the
real HA (2026.11.x) in the card picker, not only in the demo; keep the editor optional so a break in it cannot break
the card itself (the card must work with YAML alone, as now).

## 4b. Faster load: measure first, then maybe load progressively (Dan asked, 2026-11-22)

Dan: the graph is "a little slow" to appear, and a small graph needs less data than a zoomed one, so maybe load
progressively. What is known (demo, 4 series, no network): the card's own work between the reply and the first
paint is small and linear (`normalize` -> `heldBucketPoints` -> one render), and since 0.7.0 the chart no longer
redraws every line on each mouse move (hover render ~4 ms at 24 h). The one thing that cannot be measured from a
workstation without an HA credential is the WebSocket round trip itself: `history/history_during_period` for all
series over the window (one request; already `minimal_response`, `no_attributes`, no `significant_changes_only`).

Step 1 (do first, 2 minutes with Dan): set `debug: true` on the card, reload, and read `loadTimingMs` in the drawer
(`rawRequestMs`, `processingMs`, `totalMs`; statistics steps appear only when used). Ask him to try it on the LAN
and over the remote URL: the payload (about 4 x 1,440 rows for 24 h) matters more remotely. If `rawRequestMs` is
under about 500 ms there is nothing worth building; the slowness is elsewhere (first load of the JS bundle, the
dashboard itself).

Step 2 (only if `rawRequestMs` dominates): progressive load.
- First paint from `recorder/statistics_during_period` with `period: "5minute"` (about 288 rows per series for
  24 h, a small indexed table), sent at the same time as the raw request, drawn with `binsToPoints`.
- When the raw reply arrives, swap in the 1-minute held-value points (what is drawn today) and keep the raw states
  for measuring, exactly as now. Keep ONE in-flight raw promise: a measure that is made before it lands awaits it
  (do not fall back to statistics for a measure; rule 5 and 6 in the handoff still hold).
- Guards: reuse `createLatestGuard` for both replies; statistics lag the present by up to 5 minutes (the newest bin
  is partial), so draw them only until raw arrives; avoid a visible jump by keeping axes and the view unchanged
  across the swap. Windows over 48 h already draw from statistics and fetch raw per selection: unchanged.
- Zoom needs no new loading while the whole window's raw states are held (zooming is local). A level-of-detail
  fetch only matters if raw were NOT held (windows over 48 h): then zooming in below about 2 h could fetch raw for
  the view and upgrade the drawing.
- Tests: demo `latency` param; assert the chart appears before the raw reply and that the numbers are still the raw
  numbers after it (`expectedKwh`). Update DATA-SEMANTICS.md (display vs measuring sources).

## 5. A repo of its own, then HACS / Marketplace

**Warning first:** the project is now committed inside the existing PUBLIC repo `github.com/danrichardson/homeassistant_stuff`
(local commits, not pushed). `scripts/deploy-ha.sh`, `docs/DEPLOY.md`, `HA-UI-TASKS.md`, `LIVE-CHECK.md`, `NEXT.md` and
`docs/home-assistant-setup.md` name his LAN IP (192.168.29.83) and his Proxmox hosts. Pushing publishes them, and anything
pushed may be cached or indexed even if deleted later. Ask Dan before any push; scrub or generalize those names first.

State: `ha-power-measure/` is committed (2026-11-22, local only) inside `homeassistant_stuff`, whose earlier history is
unrelated (it held dashboard exports; the commit before was "wip: pre-migration snapshot"). Ask Dan first: should it be its
own repository, public or private, under what name and license? Do not guess: the choice is his.

If yes: new repo from `ha-power-measure/` (it already has `.gitignore` for `node_modules/`, `dist/`, `test-results/`,
`playwright-report/`),
add `hacs.json` (`name`, `render_readme`, `filename: ha-power-measure.js`), a GitHub release workflow that attaches
`dist/ha-power-measure.js`, a JSON schema for the YAML, an `info`-style README top section with the screenshots (they
are synthetic: say so). Keep `scripts/deploy-ha.sh`: it is Dan-specific (Proxmox host, VMID), so it should read its
hosts from the environment or move to a separate `private/` folder before the repo is public; check for the LAN IP
(`192.168.29.83`) and node names in the docs before publishing. `docs/HA-UI-TASKS.md`, `DEPLOY.md` and the handoff
name his hosts: scrub or leave them out of a public copy.

## 6. Smaller things, roughly by value

| Item | Size | Notes |
| --- | --- | --- |
| Legend chips (show / hide a series; measure only the visible ones) | S | Touches `_runtime()` and the chart's series filter; keep the table and the chart in step |
| CSV export of the selected ranges (per series, per range, per tier) | S | Build from the same `QuantityResult` the table uses; never from the drawn points |
| Counters from statistics (`sum` / `change`) | M | Only matters if a window can exceed raw retention (it cannot today: 168 h < 10 days). Skip unless the window limit changes |
| `rate_entity`: price from a rate sensor's history | M | Needs a sensor that exposes the current $/kWh (see "Peak Shaver" below); D12 deferred it |
| Touch pan, keyboard nudging of band edges | M | Pointer events are in `history-chart.ts`; `selection-model.ts` already has the math (`panShiftMs`, `shiftView`) |
| Signed / net view (battery charge vs discharge) | M | Needs a sign convention decided with Dan; the math already keeps `signedQty` |
| Fixed monthly charges in cost | S | Explicitly NOT included today (energy-only estimate); add only if Dan asks |
| More than two axes, smooth curves | L | Not wanted yet; two axes cover the cases seen |

## 7. Housekeeping worth doing once

- The HAOS data partition was 90% full (3 GB free) on 2026-11-19. Tell Dan if it is still true.
- `docs/screenshots/` were regenerated at 0.8.0 (synthetic; `SCREENSHOTS=1 npm run test:e2e -- screenshots`), with
  five of compact mode (08-12). Still worth adding: one with a TOU strip and one with two ranges.
- Open question to Dan, not a task: is the `ha-power-measure` name still right now that it is not power-only?
  Renaming the custom element would break his dashboards and the loader's resource, so only rename in a new repo.

## The Solarseed Peak Shaver (do not edit it from here)

Dan: it is installed and running an experiment; assume it is there; if it must change, hand him a prompt for its
own agent instead of changing it. As of 0.6.0 the card needs nothing from it. If Dan later wants the card to price
from a live rate (`rate_entity`), the prompt to give that agent would be, adapted to what its source shows at that
time:

```text
The Home Assistant card "HA Power Measure" prices energy by time of use and currently holds its own copy of the
tier windows and the three $/kWh rates. Please expose, from the Solarseed Peak Shaver integration, ONE read-only
sensor whose state is the current all-in $/kWh and whose attributes include the current tier name ("off-peak",
"mid-peak" or "peak"), updated when the tier changes, with state_class "measurement" and unit "USD/kWh", so
that the recorder keeps its history. Do not change any existing entity id, helper, setting or behavior of the
peak shaver. Report the entity id and a sample of the state history over a weekday.
```

Do not send it unless Dan asks: today the inline `tou:` schedule is simpler and has no cross-repo dependency.

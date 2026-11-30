# Doing UI-only tasks in Home Assistant (via Claude in Chrome)

Some changes can only be made in HA's UI: dashboard resources, dashboards, cards. No API credential is available
to agents, and the `.storage/lovelace*` files must not be edited while HA runs. Dan has **Claude in Chrome** (a
browser-extension agent) in his signed-in session. A CLI agent cannot talk to it (checked: it is not among the
reachable sessions, and no Chrome tools are exposed). The working pattern is: **the CLI agent writes a prompt,
Dan pastes it, Dan pastes the report back, the CLI agent checks the result against ground truth.**

## What worked (and how it was checked)

Two runs on 2026-11-19 / 20 registered the resource, created the "Power Measure" dashboard and its card, and
switched the resource to the loader. The agent's reports were accurate: they were confirmed afterwards by reading
HA's storage read-only from the host (see DEPLOY.md, "Read-only ground truth"). Habits worth keeping:

- Put the same rules block at the top of every prompt (below).
- Make the prompt staged and gated ("only if step 2 fully worked, do stage 2"), and make it copy the old YAML
  verbatim into its report BEFORE replacing anything. That is the rollback.
- Ask for exact values (URLs, entity ids, numbers, visible error text), not "it worked".
- It cannot read text the tool redacts (it said so about the loader's source). Don't ask it to.
- After the report: confirm with the read-only host check. Don't just trust it, and don't just distrust it.

## Rules block (paste at the top of every prompt)

```text
Home Assistant task. Rules: change only what is listed below. Do not restart or update Home Assistant, do not
install anything or use the Marketplace/HACS, do not touch any other dashboard, card, resource, automation,
script, helper, integration, entity or device setting, never enter or ask for passwords or tokens. If anything
differs from this description, stop and tell me.
HA: http://192.168.29.83:8123 (use the tab where I am already signed in as an administrator)
```

## Task A - point the resource at a file (done 2026-11-19; only needed again if the loader is replaced)

```text
Settings -> Dashboards -> three-dot menu (top right) -> Resources. Find the single entry whose URL contains
"ha-power-measure". Write down its exact current URL. EDIT that entry (do not add a second one): set the URL to
exactly /local/ha-power-measure/ha-power-measure-loader.js, keep type "JavaScript module", Save. Open the "Power
Measure" dashboard and hard-reload (Ctrl+Shift+R). Confirm the card renders with no "Custom element doesn't
exist" message. If it is broken, edit the URL back to the one you wrote down and report what you saw.
```

## Task B - add or change the card on the "Power Measure" dashboard (done)

Edit the dashboard (pencil), open the card's editor in YAML view, copy the current YAML into the report, replace
it, save, Done, reload, then check what you need (tooltip text, drag a selection, read the table). The test
dashboard is the safe place to try a new config before touching a real dashboard.

## Task D - add time-of-use cost to the card on the "Power Measure" dashboard (NOT DONE)

Prerequisite: Dan has confirmed the three rates and the holiday list (NEXT.md section 2). The prompt below uses the
rates from his helper templates, which may have drifted: edit them first. It changes only the test card.

```text
<rules block>

On the "Power Measure" dashboard (http://192.168.29.83:8123/power-measure) click the pencil (edit dashboard), open
the editor of the Energy Balance card (type custom:ha-power-measure-card) in code-editor (YAML) view. FIRST copy
its complete current YAML, verbatim, into your final report. Then make exactly two changes and nothing else:
(1) add `cost: true` to the series whose entity is sensor.vuetonia_123_1min (Grid Use); (2) add these top-level
keys to the card (keep every existing key and series exactly as it is):

  currency: USD
  tou:
    tiers:
      off-peak: { rate: 0.1073 }
      mid-peak: { rate: 0.2007 }
      peak:     { rate: 0.5185 }
    periods:
      - { tier: peak,     days: weekdays, from: "17:00", to: "21:00" }
      - { tier: mid-peak, days: weekdays, from: "07:00", to: "17:00" }
    holidays: [2026-11-26, 2026-12-25]

Save, click Done, reload. Confirm: the card renders with no error text; a thin colored strip appears under the
chart. Drag across a weekday stretch that crosses 17:00 and report, as exact text, the Grid Use row (kWh and cost)
and the text shown by the small (i) beside it. If the card shows a configuration error, put the old YAML back
immediately and report the exact error text. REPORT: the old YAML, and what you see now.
```

Check afterwards with LIVE-CHECK.md step 6 (the tier kWh must add up to the total, and the cost to the tier costs).

## Task C - replace the apexcharts "Energy Balance" card on Essential (DONE 2026-11-22)

Done by Claude in Chrome from the prompt below; confirmed afterwards by reading `.storage/lovelace.dashboard_mobile`
from the host: `views[0] / sections[2] / cards[0] / cards[0]` is now `custom:ha-power-measure-card` with
`compact: true` and the four series, and no apexcharts card is left on that dashboard. The old YAML for a rollback is
in MIGRATING-FROM-APEXCHARTS.md. The prompt's check of "one line under the plot" and "184 px before and after"
describes 0.8.0; since 0.8.1 that is the `fixed_height: true` form, and a plain compact card expands instead.

State on 2026-11-20 (read from the host): the Essential dashboard (`/dashboard-mobile/home`, "UI controlled")
still has the original `custom:apexcharts-card` titled "Energy Balance - AC & Solar" at
`views[0] / sections[2] / cards[0] / cards[0]`, i.e. NESTED INSIDE another card (a stack) in the third section of
the first view. The Tablet and Tablet2 dashboards have apexcharts cards too, but those are "Battery Charge State"
gauges, a different thing: leave them. The original config is saved in
[MIGRATING-FROM-APEXCHARTS.md](MIGRATING-FROM-APEXCHARTS.md) for rollback.

Because the card is nested, tell the agent to open the editor of the outer stack card in YAML view, copy the WHOLE
outer YAML into the report, and change only the inner card.

```text
<rules block>

On the Essential dashboard (http://192.168.29.83:8123/dashboard-mobile/home), find the graph titled "Energy
Balance - AC & Solar" (a custom:apexcharts-card, inside a stack card in the third section). Click the pencil (edit
dashboard) and open the editor of the card that CONTAINS it, in code-editor (YAML) view. FIRST copy the complete
current YAML of that outer card, verbatim, into your final report. Also write down the height in pixels of the old
graph card as it is drawn now. Then replace ONLY the inner apexcharts card with:

  type: custom:ha-power-measure-card
  title: Energy Balance - AC & Solar
  compact: true
  hours: 24
  refresh_minutes: 1
  display_average_minutes: 5
  stroke_width: 1
  series:
    - entity: sensor.ac500_dc_input_power
      name: Solar Input
      color: '#f59e0b'
    - entity: sensor.ac500_ac_input_power
      name: Power Draw (Grid -> AC500)
      color: '#14b8a6'
    - entity: sensor.ac500_ac_output_power
      name: Inverter Output
      color: '#10b981'
    - entity: sensor.vuetonia_123_1min
      name: Grid Use
      color: '#7dd3fc'

Save, click Done, hard-reload (Ctrl+Shift+R). Confirm: four coloured lines and no error text; with the pointer away
from the card there is no toolbar and no title row, only the graph with a small "Energy Balance - AC & Solar" above
the plot; moving the pointer over the card shows three small buttons at its top right. Then drag across about one
hour of the graph with the left button and report, as exact text, the one line that appears under the plot. Report
the new card's height in pixels before and after that drag (they must be equal, 184). Click the x at the right end of
that line to clear it. Change nothing else on the dashboard. If anything looks broken, or the card shows "Custom
element doesn't exist" or a configuration error, put the old YAML back immediately and report the exact text.
REPORT: the old outer YAML, the old card's height, the new card's height before and after the drag, the text of the
result line, and anything that looks wrong.
```

Before running it, Dan can look at compact mode on the test dashboard: add `compact: true` to the card on "Power
Measure" (Task B, a one-line edit) and reload. The card is 184 px high in compact mode; if the old tile was taller or
shorter, `height: <pixels>` sets the chart height (the card is 16 px more). Rollback is the old outer YAML in the
report (also in MIGRATING-FROM-APEXCHARTS.md), or removing `compact: true` to get the full card.
The AC500 sensors were confirmed to report W (so they are accepted).

# Home Assistant repository audit

Audit date **2026-11-19** (Pacific time). The review covered all **65 existing files** in this checkout outside `ha-power-measure-handoff/`. That folder was excluded from inspection. The audit used read-only checks and added documentation only.

## What matters for this deployment

- **Treat this checkout as a historical reference.** The live configuration loads its own automations, scripts, scenes, and themes. Essential is maintained in the Home Assistant UI. The repo has older versions of some of those assets and lacks several parts of the running system.
- **Keep the old battery charging YAML out of production.** Solarseed Peak Shaver and its live start, stop, and hold automations own AC500 charging. The old precharge, UPS schedule, and charge-stop rules would introduce competing control paths.
- **Keep the corresponding live helpers in place.** The November 13 HA config-entry inventory still showed 34 of the 35 exported helpers loaded under the same entry IDs. Some exported definitions have drifted, including the battery capacity and potentially the energy rates. File age is a poor measure of whether HA still relies on a helper.
- **Core is current for the audit date.** The live WebSocket greeting reported `2026.11.2`, which matches the latest November patch listed by Home Assistant. Settings > System > Updates displayed **No updates available**. The November 19 snapshot listed HAOS `18.4` and Supervisor `2026.11.0` as installed and current according to their update entities. HAOS `18.5` is for Raspberry Pi and Home Assistant Yellow. [Core 2026.11 changelog](https://www.home-assistant.io/changelogs/core-2026.11/) and [HAOS 18.5 release notes](https://github.com/home-assistant/operating-system/releases/tag/18.5).

## Evidence and limits

| Evidence | What it establishes |
| --- | --- |
| Signed-in HA UI and File editor on November 19 | Essential is UI controlled and its Home view has changed. The current integration, automation, script, blueprint, helper, and update screens corroborate the comparison. The opening section of live `configuration.yaml` shows the four expected includes and an InfluxDB section. |
| November 19 Peak Shaver state snapshot before v0.7.1 | 20 automation entities and their IDs and states, plus script, dashboard-entity, and update comparisons. The current UI showed the three Peak Shaver automations and the temporary weekend test automation. |
| November 13 automation and config-entry snapshots | Saved automation definitions for structural comparisons and helper entry IDs and load status. A loaded entry does not establish the current helper's options, its consumers, or its output quality. |
| November 19 Peak Shaver deployment record | Owner installed v0.7.1 and the post-restart check confirmed it loaded. This supersedes the v0.7.0 value in the earlier state snapshot. [Deployment verification](../../solarseed-peak-shaver/docs/weekend-test-2026-11-20.md). |

The snapshot filenames are `analysis/data/live_changes/states_before_0.7.1.json`, `analysis/data/raw/automation_configs.json`, and `analysis/data/raw/config_entries_list.json` in the local Peak Shaver checkout. See the [setup guide](home-assistant-setup.md) for access. The audit did not export the full current dashboard, pull current helper options or raw registries, render every dashboard view, or exercise device actions. It records confirmed live observations separately from dated configuration matches.

Local verification parsed all 21 YAML files, all 35 helper JSON files, and the syntax of all three Python files. It also opened and verified both PNGs and reviewed all four existing Markdown files. The YAML check recognized Home Assistant tags and checked for duplicate mapping keys. It did not perform Home Assistant schema validation or execute templates. No maintenance scripts were run.

## Repository inventory

### Root configuration and automation exports

| Files | Assessment for the current deployment |
| --- | --- |
| [README.md](../README.md) | Historical orientation and dashboard walkthrough. It describes a works-in-progress collection and provides context for the examples. Use the [setup guide](home-assistant-setup.md) for the current instance. |
| [configuration.yaml](../configuration.yaml) | Partial historical export. The include pattern still matches the opening section of the live HA file. This checkout resolves only `automations.yaml` at the configured location. Root `scripts.yaml`, `scenes.yaml`, and `themes/` are absent here and present on HA. The live file also has an InfluxDB section absent from this export. The repo's window and cost templates are useful history. Their current definitions need a live comparison. [HA include semantics](https://www.home-assistant.io/docs/configuration/splitting_configuration/). |
| [automations.yaml](../automations.yaml) | Older 41-automation export. Five IDs appear in the November 19 snapshot and 15 of the snapshot's 20 automations are absent from this export. Comparisons below show where functionality survived. Replacing the live file would also remove newer lighting, climate, notification, recorder, and battery logic. |
| [automations/ac_control.yaml](../automations/ac_control.yaml) | 18 old IDs, all absent from the November 19 snapshot. The snapshot has newer Sunset AC, Dining Room AC Follows Thermostat, and Hallway Fan Bedroom AC automations. Refer to those when maintaining this behavior. |
| [automations/battery_protection.yaml](../automations/battery_protection.yaml), [automations/ups.yaml](../automations/ups.yaml) | Six old battery protection IDs and two timed UPS IDs, all absent in the comparison. The newer Power Alerts automation was off in the snapshot. The old schedule and inverter-related rules are historical. |
| [automations/fans.yaml](../automations/fans.yaml), [automations/fridge.yaml](../automations/fridge.yaml) | Two old fan IDs and one fridge alert ID, all absent. Fan behavior has a newer automation. The comparison found no corresponding fridge alert, so confirm whether one is still intended before treating that automation as redundant. |
| [automations/misc.yaml](../automations/misc.yaml), [automations/windows.yaml](../automations/windows.yaml) | Two of three miscellaneous IDs and two of four window IDs still exist. The older generic Open Windows and Close Windows automations are absent. Current floor suggestions and door/window alerts were visible in the live UI. |
| [automations/solar.yaml](../automations/solar.yaml) | One of five IDs survives, the AC500 max DC voltage tracker. The older solar dump, charge-stop rules, and AC300 tracker IDs are absent. |
| [automations/battery_precharge/](../automations/battery_precharge/) | Three standalone variants of old rules plus two explanation files, `Readme.MD` and `3am_battery_precharge.MD`. Both the AC500 precharge and power spike files omit an ID and are single mappings. The stop-charge example is a list and changes the conditions from the root version. All three root equivalents are absent. The longer note describes a 03:00 trigger which can never pass the weekday `hour > 3` condition. The docs preserve the original design. |
| [automations/solar/](../automations/solar/) | Two older variants of root entries. The solar dump changes actions and has no live ID match. The voltage tracker changes conditions/actions and has an ID match. Prefer the live voltage tracker definition. |

The eight top-level files under `automations/` cover exactly the 41 IDs in the root file. Comparing parsed definitions, the only top-level split difference is one AC rule's alias. Neither that split nor its nested variants are included by the repo's `configuration.yaml`.

#### The five surviving automation IDs

All five were enabled in the November 19 snapshot and visible in the signed-in UI. The definition comparison uses the November 13 export.

| YAML ID | Current name | Comparison with root YAML |
| --- | --- | --- |
| `1748682156059` | AC500 Max DC Input Voltage Tracker | Alias changed. The compared definition otherwise matches. |
| `1750708910674` | Store Daily Energy Cost at 11:59 PM | Alias changed. The compared definition otherwise matches. |
| `1752814821593` | Window Logic - Daily High Forecast | Alias changed. The compared definition otherwise matches. |
| `1752816761304` | Upstairs Window Open/Close Suggestions | The November 13 definition has explicit triggers, conditions, and actions, with no `use_blueprint` reference. |
| `1752856110539` | Reset Window Suggestion Flags (12:30 AM) | Alias changed. The compared definition otherwise matches. |

The 15 snapshot-only IDs cover three Peak Shaver rules, the temporary 2026-11-20 low-end weekend test, the recorder trim, Stair Lights, Porch Light Schedule, Sonos Remotes, Garage Motion Light, Hallway Fan Bedroom AC, Sunset AC, Dining Room AC Follows Thermostat, Power Alerts, Door & Window Open/Close Alerts, and Downstairs Window Open/Close Suggestions. The weekend test is date-guarded and documented separately in the [deployment record](../../solarseed-peak-shaver/docs/weekend-test-2026-11-20.md).

### Scripts and blueprints

| Files | Assessment for the current deployment |
| --- | --- |
| [scripts/scripts.yaml](../scripts/scripts.yaml) | The scripts UI showed Piper Test and Toggle AC Cool/Off. The snapshot had `script.piper_test` and `script.toggle_ac_cool_off`. The repo dashboard also calls the toggle. Preserve the live definitions where used. The third repo script, Set Target SOC, is absent from the live scripts list and the snapshot. |
| [scripts/set_target_SOC.yaml](../scripts/set_target_SOC.yaml) and [scripts/set_target_SOC.MD](../scripts/set_target_SOC.MD) | The YAML is structurally identical to the `set_target_soc` entry in `scripts/scripts.yaml`. The prose cites 21.36 kWh and the YAML sets 21.1 kWh. The old script writes three helpers absent from the November 19 snapshot. Retain as pre-Peak-Shaver design history. |
| [blueprints/confirmable_notification.yaml](../blueprints/confirmable_notification.yaml) | A script blueprint copied from Home Assistant. Confirmable Notification appears in the live blueprint inventory. The current scripts list showed no matching instance. The export has reference value. |
| [blueprints/inverted_binary_sensor.yaml](../blueprints/inverted_binary_sensor.yaml) | A template blueprint copied from Home Assistant. The repo has no reference to it from its configuration. The automation/script blueprint screen does not settle whether a template blueprint is installed or used. No evidence ties this copy to deployment. |
| [blueprints/window_notification_by_floor.yaml](../blueprints/window_notification_by_floor.yaml) | Window Notification by Floor appears in the live blueprint inventory. The saved upstairs automation has inline logic and the repo blueprint has portability and documentation issues. Check individual consumers and the installed copy before replacing it. |

### Helper exports

All 35 JSON files are per-entry exports of Home Assistant storage records. There is no repo include or importer for them. Use the live Helpers UI and config entries when migrating or reconciling definitions.

| Directory | Snapshot evidence and disposition |
| --- | --- |
| [helpers/derivative/](../helpers/derivative/) (1) | Willa Temperature Rate entry matched, and its sensor was present. It is an input to the historical upstairs close-window template. |
| [helpers/group/](../helpers/group/) (2) | Both entries matched. The snapshot showed `sensor.upstairs_rooms` and `sensor.downstairs_rooms`. The old YAML declares `group.upstairs_rooms` and `group.downstairs_rooms`, which were absent. Verify which group or sensor the live window logic uses before changing either representation. |
| [helpers/history_stats/](../helpers/history_stats/) (3) | The three daily tariff stats entries matched and their sensors were present. Their exported sources are the daily cost sensors. Verify current counting and consumers before removing the helper definitions. |
| [helpers/integration/](../helpers/integration/) (9) | Eight IDs matched. AC300 Power Generation and its source `sensor.ac300_dc_input_power` were absent from the comparison. It is the strongest historical-only helper candidate. The Off-Peak Power and Power Usage Off-Peak Per Day exports point to `sensor.power_usage_off_peak`, which was absent. Inspect the live source options and statistics before deciding if those two helpers are stale on HA. |
| [helpers/template/](../helpers/template/) (15) | All 15 entry IDs matched. Available Battery kWh, charging/discharging power, ambient and tariff sensors, and the runtime helpers remain relevant. The runtime helpers are `number.*` entities. The snapshot has both `sensor.off_peak_power` (kWh) and `sensor.off_peak_power_2` (W), and uses suffixes for the peak power and battery discharging energy entities. Compare exact units, IDs, and consumers before making changes. |
| [helpers/utility_meter/](../helpers/utility_meter/) (5) | All five matched and the November 19 snapshot had their expected entities. Grid Used Today and Solar Produced Today also appear on the live Essential dashboard. Preserve the meter histories and verify source/reset settings if the configuration is ever rebuilt. |

### Dashboard and maintenance utilities

| Files | Assessment for the current deployment |
| --- | --- |
| [dashboard/full_dashboard.yaml](../dashboard/full_dashboard.yaml) | A useful historical design reference. The 12-view export has no YAML dashboard registration in the repo config. Live Essential is UI controlled and displays Peak Shaver target SOC, battery remaining, and a link to Grafana. It computes battery left to charge on the 23.5 kWh basis. It retains visual and functional overlap with the export. |
| [dashboard/Dashboard_Desktop.png](../dashboard/Dashboard_Desktop.png) and [dashboard/Dashboard_Phone.png](../dashboard/Dashboard_Phone.png) | Valid historical screenshots of the desktop and phone layouts. They document presentation and contain no runtime configuration. The desktop screenshot includes household labels. |
| [export_helpers.py](../export_helpers.py) | Offline exporter expecting a local `core.config_entries` input. It writes every domain, has no redaction or allowlist, can overwrite duplicate sanitized names, and imports PyYAML without using it. Keep as reference. A raw live registry may include credentials and private integration settings. |
| [split_automations.py](../split_automations.py) | Offline convenience script that categorizes by alias keywords and overwrites its output files. The repo does not load those outputs. Running it can destroy hand-edited differences and leave obsolete category files. |
| [force_remove_unreported_entities.py](../force_remove_unreported_entities.py) | Obsolete as deployment maintenance. It targets a scratch registry path, expects top-level `entities` while Home Assistant's storage wrapper places registry data under `data`, and overwrites the input after making a backup. Its predicate removes integration-disabled entries. Repository history notes the source recreates removed entries. Use the live registry UI and fix the source integration where appropriate. [Core storage format](https://github.com/home-assistant/core/blob/2026.11.2/homeassistant/helpers/storage.py#L474). |

The dashboard directly names 74 unique entities in `entity:` fields. Of those, 60 appeared in the November 19 snapshot and 14 were absent. The absent group includes seven `vatrer_battery_*` references, the old garage light, office heater, and five `foo*` references. The snapshot uses `vatrer_1_*` through `vatrer_4_*` for the current battery packs. The server-room temperature entity was `unknown` in the snapshot and showed **Unknown** on the live dashboard. All relative view links in the export resolve to its own view paths. This field scan does not count every templated reference, sub-button, or service payload.

The export depends on Bubble Card, Navbar Card, Template Entity Row, Sonos Card, Plotly Graph Card, Layout Card, Clock Weather Card, and card-mod. The November 19 snapshot had update entities for all eight. Sonos Card reported an available update from `v10.9.1` to `v10.10.3` in that earlier snapshot. The live update screen later showed no updates available. The exact current Sonos Card version and full live resource list were not read. [Home Assistant dashboard settings](https://www.home-assistant.io/dashboards/dashboards/).

## Issues to verify before using any exported YAML

1. **Battery capacity and unavailable inputs.** The exported [Available Battery kWh helper](../helpers/template/Available_Battery_kWh.json), dashboard's battery-left calculation, and old SOC script use 21.1 kWh. The live battery estimate and dashboard use a 23.5 kWh basis. Restoring the archived helper under the same entity ID would change a current planner input. The old stop rule also defaults an unavailable target to zero, which could cause a switch to `PV_PRIORITY` while charging is still needed. [Live capacity analysis](../../solarseed-peak-shaver/docs/winter-2026-findings.md).
2. **Energy pricing may be stale where these templates survive.** The three exported cost templates use off/mid/on-peak rates of 10.73, 20.07, and 51.85 cents/kWh and split a fixed `15.29 / 30.44` daily charge. PGE's public Time of Day page lists 8.93, 16.70, and 43.13 cents/kWh for the advertised components and treats holidays as off-peak. The exports distinguish weekdays and weekends and have no holiday logic. Effective billed rates depend on applicable charges and credits. Compare the current helper formulas against the household bill and tariff before changing them. No Solarseed TOU Metering config entry appeared in the saved inventory. [PGE Time of Day pricing and holidays](https://portlandgeneral.com/about/info/pricing-plans/time-of-day).
3. **Older window logic has template and notification issues.** The `# Adjust threshold` text in the upstairs closing template is inside a folded scalar and becomes part of the rendered state. Three other comparison templates convert temperature readings without guarding missing data. The window blueprint says over 90 F, tests above 80 F, and hardcodes a phone service despite exposing a notify-device input. The archived upstairs instance also passes two notification inputs the checked-in blueprint does not declare. Inspect the current templates and notification targets directly if this feature needs work. [Home Assistant template troubleshooting](https://www.home-assistant.io/docs/templating/errors/) and [using automation blueprints](https://www.home-assistant.io/docs/automation/using_blueprints/).

## Disposition

Keep the checkout as history and use Home Assistant as the source for production definitions. The most useful material to preserve is the dashboard design, the helper dependency map, and the older charge-planning history. The best candidates for later archival are the duplicate automation splits and variants, the legacy SOC artifacts, the AC300 helper export, and the three offline utilities. Archiving a repo export is independent of changing or deleting the corresponding entity on HA.

The two local branch tips differ as well. This checkout was on `main` at `957543b` (2026-09-02), one commit ahead of and behind the local `origin/main` ref `63b5037`. Comparing both tips while ignoring end-of-line whitespace leaves only `LICENSE`, which exists on the local remote-tracking ref. The audit used the checkout as requested and made no branch changes.

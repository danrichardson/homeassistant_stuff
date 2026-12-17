# Home Assistant setup and access

For house presence, Hearth's presence controls or related UniFi policies, start with
`house-presence-private/HANDOFF.md` at the workspace root. This separate private
checkout is intentionally absent from public clones. Keep its contents and recovery
bundle out of the parent repository.

## Find the live instance

| What | Where |
| --- | --- |
| Home Assistant UI on the home LAN | [http://192.168.29.83:8123](http://192.168.29.83:8123/) |
| Main household dashboard | [Essential](http://192.168.29.83:8123/dashboard-mobile/home), a UI-managed dashboard |
| Home Assistant REST and WebSocket APIs | Same host and port, under `/api/` and `/api/websocket` |
| Home Assistant OS guest | Proxmox cluster `plymptonia`, VM `240` (inventory name `haos-12.0`), last documented on `pve3` |
| Cluster access and VM placement | [Cluster operations guide](../../../Tools/torrentbox-lx/AGENTS.md), also at `~/src/Tools/torrentbox-lx/AGENTS.md` |
| Solar and battery charge planning | [Solarseed Peak Shaver agent guide](../../solarseed-peak-shaver/AGENTS.md) and [deployment handoff](../../solarseed-peak-shaver/docs/HANDOFF.md) |
| Historical exports on this workstation | `C:\Users\fubar\src\_project-solar\homeassistant_stuff`. See the [repository audit](home-assistant-audit-2026-11-19.md). |

On 2026-11-19 the LAN UI responded and the WebSocket greeting reported Core `2026.11.2`. The same-day pre-update state snapshot recorded HAOS `18.4` and Supervisor `2026.11.0`. The VM name is an inventory label. Verify VM placement in Proxmox if cluster access is needed, since guests can move.

## Inspect the system

1. Open the LAN UI from the home network or another owner-approved connection. Use an existing authorized Home Assistant session and have Dan sign in if needed. For API work, the established Peak Shaver workflow uses a temporary Home Assistant user provided by Dan for the task. Keep credentials, bearer tokens, and raw exports out of the repo, logs, and chat. The LAN URL above uses HTTP, so use it on the trusted LAN.
2. Use **Settings > System > Updates** for installed versions and pending updates. Use **Settings > Devices & services** for integrations, helpers, and entity IDs. Use **Developer tools > States** to read state and attributes. Review current automation YAML and traces under **Settings > Automations & scenes**, and review the actual dashboard and resources under **Settings > Dashboards**. The dashboard editor's raw configuration is useful for comparing a UI-managed dashboard.
3. For a larger inventory, use authenticated GET requests to `/api/config` and `/api/states` and read-only requests over `/api/websocket`. Match automations by their YAML `id` and helpers by config entry ID, since display names and entity IDs can change. The workstation's Peak Shaver checkout documents existing API helpers and the Git Bash path-conversion setting for API paths. [REST API](https://contributors.home-assistant.io/core/internals/rest-api/) and [WebSocket API](https://contributors.home-assistant.io/core/internals/websocket-api/).
4. Use **File editor** in the sidebar for read-only file inspection. It was available on 2026-11-19 and showed the configuration volume as `/homeassistant` inside that app. Home Assistant refers to the volume as `/config`. Read only the files required for the task and record the capture date. If host-level access is needed, start with the cluster guide and confirm the VM's current node and the trusted SSH host key.

| Live artifact | Source |
| --- | --- |
| YAML integrations, includes, and templates | `/config/configuration.yaml` and the includes named in that live file |
| UI-maintained YAML automations and scripts | `/config/automations.yaml` and `/config/scripts.yaml`, both included by the live configuration on 2026-11-19 |
| UI helpers and config entries | Devices & services and the entity registry. Relevant definitions can reside in `/config/.storage/core.config_entries`. |
| Dashboard and custom cards | Settings > Dashboards, the dashboard's current raw configuration, and dashboard resources. Essential is labeled **UI controlled**. On Core 2026.11, the built-in **Marketplace** succeeded HACS. [Home Assistant 2026.11 release notes](https://www.home-assistant.io/blog/2026/11/04/release-202611/). |
| Peak Shaver integration and settings | `solarseed_peak_shaver` in Devices & services. Use the sibling repo for code and release history and its handoff for ongoing battery work. |
| Recent comparison evidence | The Peak Shaver checkout keeps dated private state and automation snapshots under `analysis/data/` when available. These record past observations. Use fresh authenticated reads for current configuration and status. |

## Know which system controls what

- **Battery and solar** use the Bluetti AC500, its MQTT-backed telemetry, the Vatrer battery entities, the Solcast forecast, and the Solarseed Peak Shaver integration. The planner emits events and HA automations set `select.ac500_ups_mode`. Start with that integration and the active automations when tracing a charge, stop, or hold. `sensor.available_battery_kwh` is a planner input.
- **Grid and cost** use Emporia Vue and Home Assistant energy helpers. Check the installed helper definitions, Energy dashboard inputs, and the applicable PGE Time of Day rate before drawing billing conclusions. The sibling `solarseed-tou-metering` project contains integration code. Confirm installation in Home Assistant before relying on it.
- **Longer energy history** is linked from Essential as **View full history in Grafana**. The live HA configuration also has an InfluxDB section. For HA history and recorder retention, use the applicable automation, entity history, and statistics.
- **House controls** live in HA automations, scripts, and dashboards. Review the trace and action targets before making a change. This is the production home system. Read-only inspection is the default. Changes to automations, helpers, integrations, or device modes, and reloads, restarts, or upgrades, require explicit authorization for that work.

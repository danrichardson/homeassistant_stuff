# Replacing an apexcharts-card power graph

The first target was the "Energy Balance - AC & Solar" card on the Essential dashboard (an
`apexcharts-card` with four series). This is the old config (for rollback) and the equivalent here.

## Old card (apexcharts-card), keep this for rollback

```yaml
type: custom:apexcharts-card
header:
  show: true
  title: Energy Balance - AC & Solar
  show_states: false
graph_span: 24h
update_interval: 1min
cache: true
all_series_config:
  stroke_width: 1
  curve: smooth
  type: line
  group_by:
    func: avg
    duration: 5min
yaxis:
  - id: solar
    min: 0
    apex_config:
      tickAmount: 4
      decimalsInFloat: 0
  - id: ac
    opposite: true
    min: 0
    apex_config:
      tickAmount: 4
      decimalsInFloat: 0
apex_config:
  legend:
    show: false
  grid:
    borderColor: '#2a2a2a'
    strokeDashArray: 2
  tooltip:
    shared: true
    x:
      format: HH:mm
series:
  - entity: sensor.ac500_dc_input_power
    name: Solar Input
    color: '#f59e0b'
    yaxis_id: solar
  - entity: sensor.ac500_ac_input_power
    name: Power Draw (Grid -> AC500)
    color: '#14b8a6'
    yaxis_id: solar
  - entity: sensor.ac500_ac_output_power
    name: Inverter Output
    color: '#10b981'
    yaxis_id: solar
  - entity: sensor.vuetonia_123_1min
    name: Grid Use
    color: '#7dd3fc'
    yaxis_id: solar
```

(The original name used a right-arrow character; plain ASCII is used here.)

## Equivalent card (this project)

```yaml
type: custom:ha-power-measure-card
title: Energy Balance - AC & Solar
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
```

## What maps and what does not

| apexcharts-card | here |
| --- | --- |
| `graph_span: 24h` | `hours: 24` |
| `update_interval: 1min` | `refresh_minutes: 1` (pauses while a selection or zoom is on screen, or the tab is hidden) |
| `group_by: avg 5min` | `display_average_minutes: 5` (drawing only; measurements always use the raw readings) |
| `stroke_width`, series `name`, `color` | same names |
| `show_states: false`, legend hidden | no live value with several series; no legend (the tooltip and the results table name every series) |
| shared tooltip, `HH:mm` | shared tooltip with a colored marker per series |
| `yaxis` min 0, `tickAmount` | one shared axis, anchored at 0 for non-negative data, about 5 "nice" ticks |
| `yaxis_id` / second (right-hand) axis | **automatic**: series with a different unit (for example a temperature next to power) go on a second, right-hand axis. At most two units per card |
| `curve: smooth` | **not supported**: straight segments (with 5 minute averaging they look similar) |
| `cache: true` | not needed; history is requested once per load and reused |

New on top of the old card: measuring by dragging (the default; right-drag zooms), per-series kWh (or volume,
average, increase) for any dragged interval and for several intervals at once, time-of-use cost,
draggable selection edges, and a time-entry fallback. On a dashboard tile that is more controls than
the old graph had, so add **`compact: true`** there (0.8): the card is then a plain graph (184 px; `height:`
changes it) until it is touched, and a selection opens the result under it. Add `fixed_height: true` as well for a
tile that must never grow: the result is then one line under the plot. See "Compact mode" in the README.

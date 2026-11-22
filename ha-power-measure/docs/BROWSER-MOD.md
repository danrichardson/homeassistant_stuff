# Browser Mod popup replacement (optional, NOT TESTED)

Status: **unverified.** Written from the original brief and Browser Mod's published documentation; none of it
has been run. Browser Mod 2.4.1 IS installed on Dan's HA, so it can be tried. Treat the standalone card
(INSTALL-HA.md) as the supported path and this as an experiment to validate yourself.

The native more-info dialog cannot be given a button. What Browser Mod offers is *replacing* the popup
for chosen entities with a card you define, on the dashboards where its `popup-card` is present.

## Minimal, explicit setup

On the dashboard view you open the entity from, with Browser Mod installed:

```yaml
type: custom:popup-card
target:
  entity_id: sensor.REPLACE_WITH_YOUR_POWER_SENSOR
card:
  type: custom:ha-power-measure-card
  entity: sensor.REPLACE_WITH_YOUR_POWER_SENSOR
  hours: 24
  cost_per_kwh: 0.15
```

Start with **one explicit entity**. Targeting an area, device or label can replace unrelated popups.

## Things to check yourself

- Browser Mod's `popup_card_all_views` setting decides whether the replacement applies on every
  dashboard view or only the view holding the popup card.
- Whether it also applies when you open the entity from outside a dashboard (a device page, search, the
  entities list). Do not assume it does.
- The exact option names on your installed Browser Mod version (check its current docs).
- A generic variant using `more_info.entityId` substitution is documented upstream; verify before use.

Rollback: remove the `popup-card` from the dashboard. The native popup returns immediately.

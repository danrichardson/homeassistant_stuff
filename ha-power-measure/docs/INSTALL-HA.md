# Install in Home Assistant (generic steps)

For Dan's own environment (scripts, paths, rollback) use [DEPLOY.md](DEPLOY.md). This is the generic procedure for **you** to run. It changes your Home Assistant dashboard configuration, which on
this household is the production home system. Nothing in this repository applies it for you.

## 1. Get the file

```bash
npm ci
npm run build          # produces dist/ha-power-measure.js
```

Self-contained ES module, no runtime CDN, no secrets inside.

## 2. Copy the files to Home Assistant

Put two files in the config volume under `www/ha-power-measure/` (Samba, SSH, or the File editor app):

- `ha-power-measure.js` - the built bundle (`dist/ha-power-measure.js`)
- `ha-power-measure-loader.js` - the one-line stable entry point (`loader/ha-power-measure-loader.js`)

Files in `www` are served at `/local/...` to anyone who can reach HA, so never put secrets there. If `www`
did not exist before, Home Assistant needs one restart to start serving it.

Optional but sensible: also keep each release as `ha-power-measure-<version>.js` so you can roll back.

## 3. Register the LOADER as a dashboard resource (once)

Settings > Dashboards > Resources (menu at the top right of the Dashboards page; on some versions this
needs Advanced mode on your user profile). Add:

```yaml
url: /local/ha-power-measure/ha-power-measure-loader.js
type: module
```

Why a loader: Home Assistant serves `/local/` files with `Cache-Control: max-age=2678400` (about 31 days),
so replacing a file in place does not reach browsers that already have it, and every release would
otherwise need a resource edit. The loader never changes; it imports `ha-power-measure.js` with a fresh
`?t=<timestamp>` on every page load (one ~86 kB fetch from your own server). After that, **updating the
card is just replacing `ha-power-measure.js`** and reloading the dashboard.

If you prefer fixed releases, register `/local/ha-power-measure/ha-power-measure-<version>.js` directly
instead and edit the URL for each release. Switching back is a one-line edit either way.

## 4. Add the card

Edit a dashboard > Add card > Manual (YAML). Use the real entity id of a numeric sensor (a power sensor for
energy and cost; a temperature, a flow or a kWh meter also work):

```yaml
type: custom:ha-power-measure-card
entity: sensor.REPLACE_WITH_YOUR_SENSOR
hours: 24
cost_per_kwh: 0.15        # remove if you do not want a cost estimate
```

Or several sensors on one chart (each measured separately, never summed) with a `series:` list; see
[README.md](../README.md) for the full reference and
[MIGRATING-FROM-APEXCHARTS.md](MIGRATING-FROM-APEXCHARTS.md) for a worked example.

How a sensor is measured depends on its unit and `state_class` (power and flows are integrated, temperatures and
the like give average / lowest / highest, kWh meters give the increase); see the README. Find the ids under
Developer tools > States.

## 5. Rollback

1. Delete the card from the dashboard (and the Browser Mod popup card, if you added one).
2. Delete the resource entry.
3. Optionally delete `/config/www/ha-power-measure/`.
4. Reload the dashboard.

The card only reads history. There is nothing in the recorder to undo.

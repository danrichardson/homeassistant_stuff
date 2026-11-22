# Deploying to Dan's Home Assistant

Everything environment-specific. For the generic "how do I install a custom card" steps see
[INSTALL-HA.md](INSTALL-HA.md). Verified against the live system on 2026-11-19 / 2026-11-20.

**Authorization.** The live HA is Dan's production home system (see `../../docs/home-assistant-setup.md`:
read-only by default). Dan authorized installing and updating THIS card's files and registering its resource and dashboard
(2026-11-19), and on 2026-11-22 said "As always, deploy it when you're done" and "Deploy it, I'm not sure why you're not
deploying it": after finished, tested work, run the deploy script without asking and tell him what went out and how to roll
back. Never touch automations, helpers, integrations, other dashboards, or restart HA for this project. Dashboard CONFIG
(the card's YAML, which dashboard it is on) is not deployed from here: see HA-UI-TASKS.md.

## The environment

| Thing | Value |
| --- | --- |
| HA UI / API | `http://192.168.29.83:8123` (Core 2026.11.2 on 2026-11-19) |
| HA runs as | Proxmox VM `240` (`haos-12.0`, HAOS) on node `pve3.throughlinetech.net` (guests can move: `ssh root@pve3.throughlinetech.net qm list`) |
| Access from the workstation | root SSH to the node works non-interactively (`ssh -o BatchMode=yes -l root pve3.throughlinetech.net`). No HA login, token or password is used or stored. |
| Config volume ("/config") | on the HAOS host: `/mnt/data/supervisor/homeassistant` (reached with the QEMU guest agent: `qm guest exec 240 -- ...`). Inside the HA core container it is `/config` (`docker exec homeassistant ...`). |
| Card files | `/mnt/data/supervisor/homeassistant/www/ha-power-measure/`, served at `http://192.168.29.83:8123/local/ha-power-measure/` |
| Recorder | SQLite `/config/home-assistant_v2.db` (~800 MB), WAL mode, `purge_keep_days: 10` |
| Disk | the HAOS data partition was **90% full** (3 GB free) on 2026-11-19. The card adds ~0.5 MB. Worth Dan's attention anyway. |
| Dashboard resource | one entry, type module: `/local/ha-power-measure/ha-power-measure-loader.js` |
| Dashboard "Power Measure" | url `/power-measure`, storage mode, one sections view holding the 4-series card (config in `HANDOFF.md`) |
| Other cards present | HACS cards under `/local/community/` (apexcharts-card, mini-graph-card, Bubble Card, ...) and **Browser Mod 2.4.1** (`/browser_mod.js`) |

## What is on the server

```
www/ha-power-measure/
  ha-power-measure-loader.js   the ONLY thing registered as a resource; never changes
  ha-power-measure.js          the stable file the loader imports (always the current release)
  ha-power-measure-0.X.Y.js    immutable archive of every release (0.1.0 ... current), for rollback
```

Why a loader: HA serves `/local/` with `Cache-Control: max-age=2678400` (31 days), so replacing a file in place
does not reach browsers that already have it. The loader imports the stable file with a fresh `?t=<timestamp>` on
each page load (one ~86 kB LAN fetch). Result: **updating the card = replacing `ha-power-measure.js` and
reloading the dashboard. No resource edit, no browser work.** (If the loader is ever deleted or the resource
removed, the card disappears; the native HA UI is unaffected.)

## Deploy a new version (the normal path)

```bash
cd ha-power-measure
# 1. change code; bump the version in BOTH package.json and src/version.ts (they must match)
# 2. verify
npm run typecheck && npm test && npm run test:e2e
# 3. deploy (typecheck + unit tests + build, push, verify hashes over HTTP; a no-op if already deployed)
bash scripts/deploy-ha.sh --deploy
# 4. tell Dan to reload the dashboard (Ctrl+Shift+R is not needed: the loader fetches fresh)
```

`scripts/deploy-ha.sh` details:

- `--check` (default): read-only. Compares the local build with what HA serves (stable file, the versioned archive,
  the loader) and lists the files on the host.
- `--deploy`: runs typecheck + unit tests + build, then pushes `dist/ha-power-measure.js` as
  `ha-power-measure-<version>.js` AND over `ha-power-measure.js`, pushing via a temp file and an atomic `mv`, then
  verifies sha256 on the host and over HTTP. It refuses to overwrite an existing versioned archive with different
  bytes (versions are immutable: bump the version instead). It pushes the loader only if missing or different.
- `--rollback X.Y.Z`: copies the archived `ha-power-measure-X.Y.Z.js` over the stable file and verifies it.
- Env overrides: `PVE_HOST`, `VMID`, `HA_URL`, `SKIP_TESTS=1`.

Run it from Git Bash (the workstation's Bash tool is Git Bash even on Windows).

### Manual equivalent (if the script breaks)

```bash
D=/mnt/data/supervisor/homeassistant/www/ha-power-measure
base64 -w0 dist/ha-power-measure.js | ssh -o BatchMode=yes -l root pve3.throughlinetech.net \
  "qm guest exec 240 --pass-stdin 1 -- /bin/sh -c 'base64 -d > $D/.n.js && chmod 644 $D/.n.js && mv $D/.n.js $D/ha-power-measure.js'"
curl -s http://192.168.29.83:8123/local/ha-power-measure/ha-power-measure.js | sha256sum   # compare with dist/
```

Pitfalls: `qm guest exec` prints JSON (`"exitcode"`, `"out-data"`); a `sed` pattern containing a backslash is mangled
through it; the guest agent runs on the HAOS HOST, not inside the HA container (use `docker exec homeassistant ...`
from there for anything that needs HA's Python).

## Rollback

`bash scripts/deploy-ha.sh --rollback <previous version>` (the archives stay on the server). To remove the card
entirely: delete the card from dashboards, delete the one resource entry (Settings > Dashboards > Resources),
optionally delete `www/ha-power-measure/`, reload. Nothing is written to the recorder, so there is nothing else.

## Registering things in HA's UI (resource, dashboards, cards)

These live in HA's UI-managed storage (`.storage/lovelace*`). Do NOT edit those files while HA runs: HA holds them
in memory and overwrites them on its next save. There is no API credential available to agents (Dan creates a
temporary admin user on request; see `../../docs/home-assistant-setup.md`), so UI changes are done one of two
ways:

1. Dan does them by hand (about a minute each).
2. **Claude in Chrome** (a browser extension agent in Dan's already signed-in Chrome) does them from a prompt
   that Dan pastes. There is NO direct channel from a CLI session to it. Ready-made prompts and what has worked
   are in [HA-UI-TASKS.md](HA-UI-TASKS.md).

Read-only ground truth about what is configured (no login needed) can be had from the host:
`ssh root@pve3... qm guest exec 240 -- cat /mnt/data/supervisor/homeassistant/.storage/lovelace_resources`
(and `lovelace.<dashboard>` files; parse them with `docker exec -i homeassistant python3 -` as the helper scripts
do). Read only what the task needs.

## Verify a number independently

`bash scripts/xcheck-recorder.sh sensor.vuetonia_123_1min 2026-11-19T11:00:00Z 2026-11-19T11:55:00Z` integrates
the raw recorder rows with code that shares nothing with the card, and compares the 5-minute and hourly statistics
(read-only; `mode=ro`). Times are UTC (Pacific is UTC-8 in winter). The card's `debug: true` drawer prints the exact
UTC start and end of a selection to paste in. See [VALIDATION.md](VALIDATION.md) for the results so far.

# Home Assistant repository

Start with [Home Assistant setup and access](docs/home-assistant-setup.md) for the live instance, its configuration sources, and the read-only inspection workflow.

This repository holds historical exports and examples. Use the live configuration for deployment decisions. The [2026-11-19 audit](docs/home-assistant-audit-2026-11-19.md) records which parts still match the deployment and which have drifted.

## Maintained project in this repo

`hearth/` is NOT a historical export either. It is Dan's new dashboard (one custom card, `custom:hearth-card`), live at `/dashboard-hearth`, built in numbered chunks. Start with [hearth/HANDOFF.md](hearth/HANDOFF.md). Rewrite that handoff so a fresh agent can continue with no other context: after every chunk when separate agents run them, once per session when Dan works in one session (its "Working rules" say how).
What is next and how to build it: [hearth/ROADMAP.md](hearth/ROADMAP.md); how to review a chunk: [hearth/REVIEW.md](hearth/REVIEW.md).

`ha-power-measure/` is NOT a historical export. It is a live, maintained Home Assistant custom card (TypeScript + Lit) that is deployed on the production instance. Start with [ha-power-measure/HANDOFF.md](ha-power-measure/HANDOFF.md); deploy and rollback steps are in [ha-power-measure/docs/DEPLOY.md](ha-power-measure/docs/DEPLOY.md).

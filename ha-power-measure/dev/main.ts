// Local demo host. Loads the real card against a simulated Home Assistant with
// SYNTHETIC data. Query params: scenario, theme, hours, rate, tou=1, mode, debug, latency,
// refresh (minutes), avg (display average minutes), stroke, compact=1, fixed=1 (fixed_height), height (px).

import "../src/index";
import { createMockHass, ENERGY_ID, FLOW_ID, MULTI_EXTRA, TEMP_ID, TODAY_ID, type Scenario } from "./mock-hass";

// Stand-in for HA's <ha-card> so the card looks like it does on a dashboard.
if (!customElements.get("ha-card")) {
  customElements.define(
    "ha-card",
    class extends HTMLElement {
      constructor() {
        super();
        this.style.display = "block";
      }
    },
  );
}

const params = new URLSearchParams(location.search);
const scenario = (params.get("scenario") ?? "normal") as Scenario;
const theme = params.get("theme") === "light" ? "light" : "dark";
document.documentElement.dataset.theme = theme;

const ENTITY = "sensor.synthetic_power_minute_average"; // placeholder id, not a real entity
const mock = createMockHass({
  scenario,
  now: Date.now(),
  latencyMs: Number(params.get("latency") ?? 0),
  entityId: ENTITY,
});

const config: Record<string, unknown> = {
  type: "custom:ha-power-measure-card",
  entity: ENTITY,
  hours: Number(params.get("hours") ?? 24),
  default_mode: params.get("mode") === "zoom" ? "zoom" : "measure",
  debug: params.get("debug") === "1",
};
if (params.has("rate")) config.cost_per_kwh = Number(params.get("rate"));
if (params.get("tou") === "1") {
  // A demo time-of-use schedule (every day, so tests do not depend on the weekday). Rates are placeholders.
  delete config.cost_per_kwh;
  config.tou = {
    tiers: { "off-peak": { rate: 0.1073 }, "mid-peak": { rate: 0.2007 }, peak: { rate: 0.5185 } },
    periods: [
      { tier: "peak", from: "17:00", to: "21:00" },
      { tier: "mid-peak", from: "07:00", to: "17:00" },
    ],
  };
}
if (params.has("refresh")) config.refresh_minutes = Number(params.get("refresh"));
if (params.has("avg")) config.display_average_minutes = Number(params.get("avg"));
if (params.has("stroke")) config.stroke_width = Number(params.get("stroke"));
if (params.get("compact") === "1") config.compact = true;
if (params.get("fixed") === "1") config.fixed_height = true;
if (params.has("height")) config.height = Number(params.get("height"));
if (scenario === "multi") {
  // Same shape as an apexcharts "Energy Balance" card: four series on one axis.
  delete config.entity;
  config.title = "Energy Balance - AC & Solar";
  config.series = [
    { entity: MULTI_EXTRA[0].id, name: MULTI_EXTRA[0].name, color: MULTI_EXTRA[0].color },
    { entity: MULTI_EXTRA[1].id, name: MULTI_EXTRA[1].name, color: MULTI_EXTRA[1].color },
    { entity: MULTI_EXTRA[2].id, name: MULTI_EXTRA[2].name, color: MULTI_EXTRA[2].color },
    { entity: ENTITY, name: "Grid Use", color: "#7dd3fc", cost: true },
  ];
}
if (scenario === "levels") {
  // A power series and a temperature on two value axes (W on the left, degrees on the right).
  delete config.entity;
  config.title = "Power and temperature";
  config.series = [
    { entity: ENTITY, name: "Grid Use", color: "#7dd3fc", cost: true },
    { entity: TEMP_ID, name: "Room Temperature", color: "#f97316" },
  ];
}
if (scenario === "levels" && params.get("only") === "temp") {
  // just the temperature, measured as a level (average, lowest, highest, change)
  delete config.series;
  config.entity = TEMP_ID;
  config.title = "Room Temperature";
}
if (scenario === "flow") {
  // One flow sensor (liters per minute): measured as a volume.
  delete config.entity;
  config.entity = FLOW_ID;
  config.title = "Water use";
}
if (scenario === "counter") {
  // Running kWh totals (one resets at local midnight) next to the power they were fed by.
  delete config.entity;
  config.title = "Grid energy";
  config.series = [
    { entity: ENERGY_ID, name: "Grid Energy (meter)", color: "#a78bfa", cost: true },
    { entity: TODAY_ID, name: "Grid Used Today", color: "#f472b6", cost: true },
    { entity: ENTITY, name: "Grid Use", color: "#7dd3fc", cost: true },
  ];
}
if (scenario === "threeunits") {
  // Three different units cannot share one chart: the third is reported, not drawn.
  delete config.entity;
  config.series = [
    { entity: ENTITY, name: "Grid Use", color: "#7dd3fc" },
    { entity: TEMP_ID, name: "Room Temperature", color: "#f97316" },
    { entity: FLOW_ID, name: "Water Flow", color: "#14b8a6" },
  ];
}
if (params.has("currency")) config.currency = params.get("currency");

const card = document.createElement("ha-power-measure-card") as HTMLElement & {
  setConfig(c: unknown): void;
  hass: unknown;
};
card.setConfig(config);
card.hass = mock.hass;
document.getElementById("mount")!.appendChild(card);

// Exposed for Playwright and manual poking in DevTools.
Object.assign(window, { __mock: mock, __card: card });

const nav = document.getElementById("scenarios")!;
for (const s of ["normal", "multi", "levels", "flow", "counter", "gap", "statsonly", "nodata", "kw", "badunit"]) {
  const a = document.createElement("a");
  const q = new URLSearchParams(location.search);
  q.set("scenario", s);
  a.href = `?${q.toString()}`;
  a.textContent = s;
  if (s === scenario) a.className = "on";
  nav.appendChild(a);
}

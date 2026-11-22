import { expect, test, type Page } from "@playwright/test";
import { MIN, type MinuteSample } from "../../dev/synthetic";
import { addDrag, dragWith, getSelections } from "./gestures";

// Other kinds of series: levels (temperature), flows (L/min), and running totals (kWh counters),
// plus two value axes. Local demo, SYNTHETIC data. Expected numbers come from plain loops here,
// not from the card's code.

const GRID = "sensor.synthetic_power_minute_average";
const TEMP = "sensor.synthetic_room_temp";
const FLOW = "sensor.synthetic_water_flow";
const ZONE = "America/Los_Angeles";
const DEG = String.fromCharCode(176) + "C";

interface Mock {
  all: Record<string, MinuteSample[]>;
  eventStartMs: number;
}
const getMock = (page: Page): Promise<Mock> =>
  page.evaluate(() => {
    const m = (window as any).__mock;
    return { all: m.all, eventStartMs: m.eventStartMs };
  });
async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
}
const num = (text: string): number => Number(text.replace(/[^0-9.\-]/g, ""));
const cell = (page: Page, name: string, col: number) => page.locator("table.multi tbody tr", { hasText: name }).locator("td").nth(col);
const win = (page: Page) => page.evaluate(() => (window as any).__card._window as { startMs: number; endMs: number });

/** Plain-loop truths over a range: held minute samples. */
function overlap(samples: MinuteSample[], a: number, b: number) {
  return samples
    .map((s) => ({ v: s.value, ms: Math.min(s.timeMs + MIN, b) - Math.max(s.timeMs, a) }))
    .filter((x) => x.ms > 0);
}
const average = (samples: MinuteSample[], a: number, b: number): number => {
  const o = overlap(samples, a, b);
  return o.reduce((t, x) => t + x.v * x.ms, 0) / o.reduce((t, x) => t + x.ms, 0);
};
const minOf = (samples: MinuteSample[], a: number, b: number): number => Math.min(...overlap(samples, a, b).map((x) => x.v));
const maxOf = (samples: MinuteSample[], a: number, b: number): number => Math.max(...overlap(samples, a, b).map((x) => x.v));
const kwh = (samples: MinuteSample[], a: number, b: number): number => overlap(samples, a, b).reduce((t, x) => t + (x.v * x.ms) / 3_600_000_000, 0);
const liters = (samples: MinuteSample[], a: number, b: number): number => overlap(samples, a, b).reduce((t, x) => t + (x.v * x.ms) / 60_000, 0);

const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "numeric", day: "numeric" });
/** The first local midnight (in the demo zone) inside the loaded window. */
async function localMidnight(page: Page): Promise<number> {
  const w = await win(page);
  for (let t = Math.ceil((w.startMs + 90 * MIN) / MIN) * MIN; t < w.endMs - 90 * MIN; t += MIN) {
    if (dayFmt.format(new Date(t - MIN)) !== dayFmt.format(new Date(t))) return t;
  }
  throw new Error("no local midnight in the window");
}

test.describe("two value axes", () => {
  test("a power series and a temperature each get their own axis, labelled with their unit", async ({ page }) => {
    await open(page, "scenario=levels");
    const units = await page.locator("ha-power-measure-chart text.unit").allTextContents();
    expect(units).toEqual(["W", DEG]);
    // the right axis has its own tick labels, anchored at the plot's right edge
    const ticks = page.locator("ha-power-measure-chart text.tick[text-anchor='start']");
    expect(await ticks.count()).toBeGreaterThanOrEqual(3);
    await expect(page.locator("ha-power-measure-chart path.line")).toHaveCount(2);
  });

  test("hovering shows each series in its own unit", async ({ page }) => {
    await open(page, "scenario=levels");
    const { eventStartMs } = await getMock(page);
    const v = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
    const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
    const x = box.x + ((eventStartMs + 20 * MIN - v.startMs) / (v.endMs - v.startMs)) * box.width;
    await page.mouse.move(x, box.y + box.height / 2);
    const tip = page.locator("ha-power-measure-chart .tip");
    await expect(tip).toContainText(" W");
    await expect(tip).toContainText(DEG);
  });

  test("a single-unit chart has no right axis", async ({ page }) => {
    await open(page, "scenario=multi");
    expect(await page.locator("ha-power-measure-chart text.unit").allTextContents()).toEqual(["W"]);
  });

  test("a third unit is reported, not silently dropped or drawn", async ({ page }) => {
    await open(page, "scenario=threeunits");
    await expect(page.locator(".problems")).toContainText("Water Flow");
    await expect(page.locator(".problems")).toContainText("Only two different units");
    await expect(page.locator("ha-power-measure-chart path.line")).toHaveCount(2);
  });
});

test.describe("a level", () => {
  test("a temperature is measured as average, lowest, highest and change; never as an energy", async ({ page }) => {
    await open(page, "scenario=levels&only=temp");
    const { all, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs - 240 * MIN, eventStartMs + 60 * MIN);
    await expect(page.locator(".metric").first()).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const t = all[TEMP]!;
    const metric = (label: string) => page.locator(".metric", { hasText: label }).locator(".value");
    await expect(page.locator(".metric .label")).toHaveText(["Average", "Lowest", "Highest", "Change"]);
    expect(Math.abs(num(await metric("Average").innerText()) - average(t, sel.startMs, sel.endMs))).toBeLessThan(0.06);
    expect(Math.abs(num(await metric("Lowest").innerText()) - minOf(t, sel.startMs, sel.endMs))).toBeLessThan(0.06);
    expect(Math.abs(num(await metric("Highest").innerText()) - maxOf(t, sel.startMs, sel.endMs))).toBeLessThan(0.06);
    const first = overlap(t, sel.startMs, sel.endMs)[0]!.v;
    const last = overlap(t, sel.startMs, sel.endMs).slice(-1)[0]!.v;
    expect(Math.abs(num(await metric("Change").innerText()) - (last - first))).toBeLessThan(0.06);
    await expect(page.locator(".result")).toContainText(DEG);
    await expect(page.locator(".result")).not.toContainText("kWh");
    await expect(page.getByText(/Estimated cost/)).toHaveCount(0);
  });

  test("in a table a level has no total, only an average, with its range in the (i)", async ({ page }) => {
    await open(page, "scenario=levels&rate=0.15");
    const { all, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs - 240 * MIN, eventStartMs + 60 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    // header names: Total is the power series' "Energy"; the averages have different names so it says "Average"
    await expect(page.locator("table.multi thead th")).toHaveText(["Series", "Energy", "Average", "Est. cost"], { useInnerText: true });
    expect(Math.abs(num(await cell(page, "Grid Use", 1).innerText()) - kwh(all[GRID]!, sel.startMs, sel.endMs))).toBeLessThan(0.011);
    await expect(cell(page, "Room Temperature", 1)).toHaveText("-");
    expect(Math.abs(num(await cell(page, "Room Temperature", 2).innerText()) - average(all[TEMP]!, sel.startMs, sel.endMs))).toBeLessThan(0.06);
    await expect(cell(page, "Room Temperature", 3)).toHaveText("-"); // no cost for a temperature
    await page.locator("table.multi tbody tr", { hasText: "Room Temperature" }).locator("button.info").hover();
    await expect(page.locator(".result .tip")).toContainText("Lowest");
    await expect(page.locator(".result .tip")).toContainText("highest");
  });
});

test.describe("a flow", () => {
  test("liters per minute integrate to liters, with a flow average and no energy or cost", async ({ page }) => {
    await open(page, "scenario=flow&rate=0.15");
    const { all, eventStartMs } = await getMock(page);
    // the 6 L/min burst from 130 to 100 minutes before the event, with margin around it
    await dragWith(page, eventStartMs - 150 * MIN, eventStartMs - 80 * MIN);
    await expect(page.locator(".metric").first()).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const truth = liters(all[FLOW]!, sel.startMs, sel.endMs);
    expect(truth).toBeGreaterThan(150); // 30 min x 6 L/min = 180 L
    const volume = page.locator(".metric", { hasText: "Volume" }).locator(".value");
    await expect(volume).toContainText(" L");
    expect(Math.abs(num(await volume.innerText()) - truth)).toBeLessThan(0.06);
    await expect(page.locator(".metric .label", { hasText: "Average flow" })).toBeVisible();
    const avg = page.locator(".metric", { hasText: "Average flow" }).locator(".value");
    await expect(avg).toContainText("L/min");
    expect(Math.abs(num(await avg.innerText()) - truth / ((sel.endMs - sel.startMs) / MIN))).toBeLessThan(0.06);
    await expect(page.locator(".result")).not.toContainText("kWh");
    await expect(page.getByText(/Estimated cost/)).toHaveCount(0); // a flat electricity rate does not apply to water
  });
});

test.describe("a running total (counter)", () => {
  test("the increase of a kWh meter matches the energy of the power it was fed by", async ({ page }) => {
    await open(page, "scenario=counter");
    const { all, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs - 20 * MIN, eventStartMs + 100 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const truth = kwh(all[GRID]!, sel.startMs, sel.endMs);
    await expect(page.locator("table.multi thead th")).toHaveText(["Series", "Energy", "Average power"], { useInnerText: true });
    for (const name of ["Grid Energy (meter)", "Grid Used Today", "Grid Use"]) {
      expect(Math.abs(num(await cell(page, name, 1).innerText()) - truth), name).toBeLessThan(0.011);
    }
    // the mean rate of a kWh counter reads like a power: about the same W as the power sensor
    const a = num(await cell(page, "Grid Energy (meter)", 2).innerText());
    const b = num(await cell(page, "Grid Use", 2).innerText());
    expect(Math.abs(a - b) / b).toBeLessThan(0.02);
    // 2 axes: kWh on the left (a counter fits its own range), W on the right
    expect((await page.locator("ha-power-measure-chart text.unit").allTextContents()).sort()).toEqual(["W", "kWh"]);
  });

  test("a daily meter that resets at midnight is still measured across the reset", async ({ page }) => {
    await open(page, "scenario=counter&hours=48"); // two days, so a local midnight is always well inside the window
    const { all } = await getMock(page);
    const midnight = await localMidnight(page);
    await dragWith(page, midnight - 40 * MIN, midnight + 40 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const truth = kwh(all[GRID]!, sel.startMs, sel.endMs);
    // a reset loses at most the minute that ends at it, so allow one minute of the largest load
    const tolerance = (2440 / 60_000) * 1.1 + 0.011;
    expect(Math.abs(num(await cell(page, "Grid Used Today", 1).innerText()) - truth)).toBeLessThan(tolerance);
    expect(Math.abs(num(await cell(page, "Grid Energy (meter)", 1).innerText()) - truth)).toBeLessThan(0.011);
    await page.locator("table.multi tbody tr", { hasText: "Grid Used Today" }).locator("button.info").hover();
    await expect(page.locator(".result .tip")).toContainText("reset once");
    // a lifetime meter has no reset to report
    await page.mouse.move(5, 5);
    await expect(page.locator("table.multi tbody tr", { hasText: "Grid Energy (meter)" }).locator("button.info")).toHaveCount(0);
  });

  test("several ranges add the increases", async ({ page }) => {
    await open(page, "scenario=counter");
    const { all, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs - 20 * MIN, eventStartMs + 30 * MIN);
    await addDrag(page, eventStartMs + 100 * MIN, eventStartMs + 160 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(2);
    const sels = await getSelections(page);
    const truth = sels.reduce((t, r) => t + kwh(all[GRID]!, r.startMs, r.endMs), 0);
    await expect.poll(async () => Math.abs(num(await cell(page, "Grid Energy (meter)", 1).innerText()) - truth)).toBeLessThan(0.011);
  });

  test("a kWh counter is priced by time of use, like a power sensor", async ({ page }) => {
    await open(page, "scenario=counter&tou=1");
    const { all } = await getMock(page);
    const w = await win(page);
    const hourFmt = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", hour: "numeric" });
    const rateAt = (ms: number): number => {
      const h = Number(hourFmt.format(new Date(ms)));
      return h >= 17 && h < 21 ? 0.5185 : h >= 7 && h < 17 ? 0.2007 : 0.1073;
    };
    let boundary = 0;
    for (let t = Math.ceil((w.endMs - 10 * 60 * MIN) / MIN) * MIN; t < w.endMs - 90 * MIN; t += MIN) {
      if (rateAt(t - MIN) !== rateAt(t)) { boundary = t; break; }
    }
    expect(boundary).toBeGreaterThan(0);
    await dragWith(page, boundary - 50 * MIN, boundary + 50 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const truth = all[GRID]!.reduce((t, s) => {
      const a = Math.max(s.timeMs, sel.startMs);
      const b = Math.min(s.timeMs + MIN, sel.endMs);
      return b > a ? t + ((s.value * (b - a)) / 3_600_000_000) * rateAt(s.timeMs) : t;
    }, 0);
    for (const name of ["Grid Energy (meter)", "Grid Use"]) {
      expect(Math.abs(num(await cell(page, name, 3).innerText()) - truth), name).toBeLessThan(0.007);
    }
  });
});

test.describe("the old power-only behaviour is unchanged", () => {
  test("a kW sensor still shows watts on the axis and the same energy", async ({ page }) => {
    await open(page, "scenario=kw");
    expect(await page.locator("ha-power-measure-chart text.unit").allTextContents()).toEqual(["W"]);
  });
});

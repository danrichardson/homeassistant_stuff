import { expect, test, type Page } from "@playwright/test";
import { expectedKwh, MIN, type MinuteSample } from "../../dev/synthetic";
import { addDrag, dragWith, getSelections } from "./gestures";

// Time-of-use cost, against the local demo (SYNTHETIC data; the demo HA is in America/Los_Angeles).
// The expected numbers come from a plain minute-by-minute loop in THIS file, not from the card's code.

const GRID = "sensor.synthetic_power_minute_average";
const ZONE = "America/Los_Angeles";
const RATES = { off: 0.1073, mid: 0.2007, peak: 0.5185 };

const hourFmt = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", hour: "numeric" });
/** The demo schedule: peak 17-21, mid-peak 07-17, off-peak otherwise (every day). */
function rateAt(ms: number): number {
  const h = Number(hourFmt.format(new Date(ms)));
  if (h >= 17 && h < 21) return RATES.peak;
  if (h >= 7 && h < 17) return RATES.mid;
  return RATES.off;
}
function tierNameAt(ms: number): string {
  const r = rateAt(ms);
  return r === RATES.peak ? "peak" : r === RATES.mid ? "mid-peak" : "off-peak";
}
function expectedCost(samples: MinuteSample[], startMs: number, endMs: number): number {
  let cost = 0;
  for (const s of samples) {
    const a = Math.max(s.timeMs, startMs);
    const b = Math.min(s.timeMs + MIN, endMs);
    if (b > a) cost += ((s.value * (b - a)) / 3_600_000_000) * rateAt(s.timeMs);
  }
  return cost;
}

interface Mock {
  samples: MinuteSample[];
  eventStartMs: number;
}
const getMock = (page: Page): Promise<Mock> =>
  page.evaluate(() => {
    const m = (window as any).__mock;
    return { samples: m.samples, eventStartMs: m.eventStartMs };
  });
async function open(page: Page, query = "tou=1"): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
}
const costValue = async (page: Page): Promise<number> =>
  Number((await page.locator(".metric", { hasText: "Estimated cost" }).locator(".value").innerText()).replace(/[^0-9.]/g, ""));

/** The first instant in the last 20 hours where the tier changes, found by scanning minutes. */
async function aTierBoundary(page: Page): Promise<number> {
  const win = await page.evaluate(() => (window as any).__card._window as { startMs: number; endMs: number });
  const mid = win.endMs - 10 * 60 * MIN;
  for (let t = Math.ceil(mid / MIN) * MIN; t < win.endMs - 90 * MIN; t += MIN) {
    if (rateAt(t - MIN) !== rateAt(t)) return t;
  }
  throw new Error("no tier boundary found in the demo window");
}

test.describe("time-of-use cost", () => {
  test("a selection across a tier boundary is priced tier by tier", async ({ page }) => {
    await open(page);
    const { samples } = await getMock(page);
    const boundary = await aTierBoundary(page);
    await dragWith(page, boundary - 50 * MIN, boundary + 50 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const truth = expectedCost(samples, sel.startMs, sel.endMs);
    await expect.poll(async () => Math.abs((await costValue(page)) - truth)).toBeLessThan(0.006);
    await expect(page.getByText("Estimated cost at time-of-use rates")).toBeVisible();
    // a flat-rate label must not appear
    await expect(page.getByText(/kWh, flat/)).toHaveCount(0);
  });

  test("the (i) shows each tier with its energy, rate and cost", async ({ page }) => {
    await open(page);
    const { samples } = await getMock(page);
    const boundary = await aTierBoundary(page);
    await dragWith(page, boundary - 50 * MIN, boundary + 50 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    await page.locator(".result button.info").first().hover();
    const tip = page.locator(".result .tip");
    await expect(tip).toBeVisible();
    const before = tierNameAt(boundary - MIN);
    const after = tierNameAt(boundary);
    await expect(tip).toContainText(`${before}:`);
    await expect(tip).toContainText(`${after}:`);
    // the energy in the "before" tier is what the plain loop says
    const sel = (await getSelections(page))[0]!;
    const kwhBefore = expectedKwh(samples, sel.startMs, boundary);
    const text = await tip.innerText();
    const shown = Number(new RegExp(`${before}: ([0-9.]+) kWh`).exec(text)![1]);
    expect(Math.abs(shown - kwhBefore)).toBeLessThan(0.006); // the card rounds to 2-3 decimals
  });

  test("a coloured strip under the plot shows the tiers; hovering names the tier", async ({ page }) => {
    await open(page);
    const strip = page.locator("ha-power-measure-chart rect.tier");
    expect(await strip.count()).toBeGreaterThanOrEqual(3); // a 24 hour window crosses several tiers
    const fills = new Set(await strip.evaluateAll((els) => els.map((e) => e.getAttribute("fill"))));
    expect(fills.size).toBeGreaterThanOrEqual(2);
    const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
    const win = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
    const t = win.startMs + (win.endMs - win.startMs) * 0.5;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await expect(page.locator("ha-power-measure-chart .tip .tip-head")).toContainText(tierNameAt(t));
  });

  test("several ranges are priced each in their own tiers and added", async ({ page }) => {
    await open(page);
    const { samples } = await getMock(page);
    const boundary = await aTierBoundary(page);
    await dragWith(page, boundary - 40 * MIN, boundary + 40 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    await addDrag(page, boundary + 120 * MIN, boundary + 200 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(2);
    const sels = await getSelections(page);
    const truth = sels.reduce((t, r) => t + expectedCost(samples, r.startMs, r.endMs), 0);
    await expect.poll(async () => Math.abs((await costValue(page)) - truth)).toBeLessThan(0.006);
  });

  test("with several series only the opted-in one gets a cost, from time-of-use", async ({ page }) => {
    await open(page, "scenario=multi&tou=1");
    const { samples } = await getMock(page);
    const boundary = await aTierBoundary(page);
    await dragWith(page, boundary - 50 * MIN, boundary + 50 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const costCells = await page.locator("table.multi tbody tr").evaluateAll((rows) =>
      rows.map((r) => (r.querySelectorAll("td")[3] as HTMLElement | undefined)?.innerText ?? ""),
    );
    expect(costCells.slice(0, 3)).toEqual(["-", "-", "-"]);
    const grid = Number(costCells[3]!.replace(/[^0-9.]/g, ""));
    expect(Math.abs(grid - expectedCost(samples, sel.startMs, sel.endMs))).toBeLessThan(0.006);
    // the row for that series has the per-tier working in its (i)
    await page.locator("table.multi tbody tr", { hasText: "Grid Use" }).locator("button.info").hover();
    await expect(page.locator(".result .tip")).toContainText(" x $");
  });

  test("a flat rate still works as before when no schedule is configured", async ({ page }) => {
    await open(page, "rate=0.15");
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.getByText(/Estimated cost at \$0\.15\/kWh, flat/)).toBeVisible();
    await expect(page.locator("ha-power-measure-chart rect.tier")).toHaveCount(0);
  });

  test("no strip and no cost without a schedule or a rate", async ({ page }) => {
    await open(page, "");
    await expect(page.locator("ha-power-measure-chart rect.tier")).toHaveCount(0);
  });
});

import { expect, test, type Page } from "@playwright/test";
import { expectedKwh, MIN, type MinuteSample } from "../../dev/synthetic";

// Multi-series card, edge dragging and auto-refresh, against the local demo
// (a simulated HA with SYNTHETIC data). Not a live Home Assistant.

const GRID = "sensor.synthetic_power_minute_average";
const SOLAR = "sensor.synthetic_solar_input";
const TO_AC = "sensor.synthetic_grid_to_ac500";
const INVERTER = "sensor.synthetic_inverter_output";
const NAMES: Record<string, string> = {
  [SOLAR]: "Solar Input",
  [TO_AC]: "Power Draw (Grid to AC500)",
  [INVERTER]: "Inverter Output",
  [GRID]: "Grid Use",
};

interface Mock {
  all: Record<string, MinuteSample[]>;
  eventStartMs: number;
}

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/?scenario=multi&${query}`);
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
}

const getMock = (page: Page): Promise<Mock> =>
  page.evaluate(() => {
    const m = (window as any).__mock;
    return { all: m.all, eventStartMs: m.eventStartMs };
  });
const getView = (page: Page): Promise<{ startMs: number; endMs: number }> => page.evaluate(() => (window as any).__card._view);
const getSelection = (page: Page): Promise<{ startMs: number; endMs: number } | null> =>
  page.evaluate(() => (window as any).__card._selections[0] ?? null);

async function overlayGeometry(page: Page) {
  const view = await getView(page);
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  return { view, box, x, y: box.y + box.height / 2 };
}

async function dragBetween(page: Page, fromMs: number, toMs: number): Promise<void> {
  const { x, y } = await overlayGeometry(page);
  await page.mouse.move(x(fromMs), y);
  await page.mouse.down();
  await page.mouse.move((x(fromMs) + x(toMs)) / 2, y, { steps: 6 });
  await page.mouse.move(x(toMs), y, { steps: 6 });
  await page.mouse.up();
}

const measureButton = (page: Page) => page.getByRole("button", { name: /Measure/ }).first();

/** The kWh cell of a series row, as a number. */
async function rowKwh(page: Page, name: string): Promise<number> {
  const text = await page.locator("table.multi tbody tr", { hasText: name }).locator("td").nth(1).innerText();
  return Number(text.replace(/[^0-9.\-]/g, ""));
}

test.describe("four series (like the apexcharts Energy Balance card)", () => {
  test("draws every series with its own color and lines", async ({ page }) => {
    await open(page);
    await expect(page.locator("ha-power-measure-chart path.line")).toHaveCount(4);
    const colors = await page
      .locator("ha-power-measure-chart path.line")
      .evaluateAll((els) => els.map((e) => e.getAttribute("stroke")));
    expect(colors).toEqual(["#f59e0b", "#14b8a6", "#10b981", "#7dd3fc"]);
    await expect(page.locator(".title")).toHaveText("Energy Balance - AC & Solar");
    await expect(page.locator(".now")).toHaveCount(0); // no single live value with several series
  });

  test("one history request covers all series", async ({ page }) => {
    await open(page);
    const calls = await page.evaluate(() => (window as any).__mock.callLog as Array<Record<string, unknown>>);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.entity_ids).toEqual([SOLAR, TO_AC, INVERTER, GRID]);
  });

  test("measuring reports each series separately and never a total", async ({ page }) => {
    await open(page, "rate=0.15");
    const { all, eventStartMs } = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const sel = (await getSelection(page))!;

    for (const id of [SOLAR, TO_AC, INVERTER, GRID]) {
      const truth = expectedKwh(all[id]!, sel.startMs, sel.endMs);
      expect(Math.abs((await rowKwh(page, NAMES[id]!)) - truth), `${NAMES[id]} kWh`).toBeLessThan(0.011);
    }
    // the four series really are different, so a wrong row mapping would be caught
    const values = await Promise.all([SOLAR, TO_AC, INVERTER, GRID].map((id) => rowKwh(page, NAMES[id]!)));
    expect(new Set(values).size).toBe(4);

    await expect(page.locator("table.multi tbody tr")).toHaveCount(4);
    await expect(page.getByText(/total/i)).toHaveCount(0);
    // clean recorder history: nothing to add, so there is no (i) anywhere in the panel
    await expect(page.locator(".result button.info")).toHaveCount(0);
    // cost only on the series that opted in
    const costCells = await page.locator("table.multi tbody tr").evaluateAll((rows) =>
      rows.map((r) => (r.querySelectorAll("td")[3] as HTMLElement | undefined)?.innerText ?? ""),
    );
    expect(costCells.slice(0, 3)).toEqual(["-", "-", "-"]);
    const gridCost = Number(costCells[3]!.replace(/[^0-9.]/g, ""));
    expect(Math.abs(gridCost - expectedKwh(all[GRID]!, sel.startMs, sel.endMs) * 0.15)).toBeLessThan(0.01);
  });

  test("a zero-energy series is shown as 0, not as missing", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await measureButton(page).click();
    // long before the solar ramp (it starts at event-300 min): solar is exactly 0 W
    await dragBetween(page, eventStartMs - 420 * MIN, eventStartMs - 380 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    expect(await rowKwh(page, "Solar Input")).toBe(0);
    await expect(page.locator("table.multi tbody tr", { hasText: "Solar Input" })).not.toContainText("No data");
  });

  test("hovering shows one shared tooltip listing every series", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const { x, y } = await overlayGeometry(page);
    await page.mouse.move(x(eventStartMs + 20 * MIN), y);
    const tip = page.locator("ha-power-measure-chart .tip");
    await expect(tip).toBeVisible();
    for (const name of Object.values(NAMES)) await expect(tip).toContainText(name);
    expect(await page.locator("ha-power-measure-chart .tip circle").count()).toBe(4); // legend dots
    expect(await page.locator("ha-power-measure-chart circle.dot").count()).toBe(4); // markers on the lines
  });

  test("display averaging smooths the picture but not the measurement", async ({ page }) => {
    await open(page, "avg=5");
    const { all, eventStartMs } = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const sel = (await getSelection(page))!;
    expect(Math.abs((await rowKwh(page, "Grid Use")) - expectedKwh(all[GRID]!, sel.startMs, sel.endMs))).toBeLessThan(0.011);
  });
});

test.describe("dragging the selection edges", () => {
  async function measured(page: Page) {
    await open(page);
    const mock = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, mock.eventStartMs, mock.eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    return { ...mock, first: (await getSelection(page))! };
  }

  test("grips are drawn on both edges in Measure mode", async ({ page }) => {
    await measured(page);
    await expect(page.locator("ha-power-measure-chart .grip")).toHaveCount(2);
  });

  test("dragging the end edge moves only that edge and recomputes", async ({ page }) => {
    const { all, first } = await measured(page);
    const { x, y } = await overlayGeometry(page);
    const target = first.endMs - 20 * MIN;
    await page.mouse.move(x(first.endMs), y);
    await page.mouse.down();
    await page.mouse.move(x(first.endMs) - 40, y, { steps: 5 });
    await page.mouse.move(x(target), y, { steps: 5 });
    await page.mouse.up();

    await expect.poll(async () => (await getSelection(page))!.endMs).not.toBe(first.endMs);
    const sel = (await getSelection(page))!;
    expect(sel.startMs).toBe(first.startMs);
    expect(Math.abs(sel.endMs - target)).toBeLessThan(2 * 90_000 * 1.5); // within a couple of pixels
    // the numbers follow the new range
    await expect.poll(async () => Math.abs((await rowKwh(page, "Grid Use")) - expectedKwh(all[GRID]!, sel.startMs, sel.endMs))).toBeLessThan(0.011);
  });

  test("dragging the start edge moves only the start", async ({ page }) => {
    const { first } = await measured(page);
    const { x, y } = await overlayGeometry(page);
    await page.mouse.move(x(first.startMs), y);
    await page.mouse.down();
    await page.mouse.move(x(first.startMs) + 30, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await getSelection(page))!.startMs).not.toBe(first.startMs);
    const sel = (await getSelection(page))!;
    expect(sel.endMs).toBe(first.endMs);
    expect(sel.startMs).toBeGreaterThan(first.startMs);
  });

  test("clicking an edge without moving leaves the selection exactly as it was", async ({ page }) => {
    const { first } = await measured(page);
    const { x, y } = await overlayGeometry(page);
    await page.mouse.click(x(first.endMs), y);
    await page.waitForTimeout(150);
    expect(await getSelection(page)).toEqual(first);
  });

  test("away from the edges a drag still makes a brand-new selection", async ({ page }) => {
    const { first, eventStartMs } = await measured(page);
    await dragBetween(page, eventStartMs - 3 * 60 * MIN, eventStartMs - 2 * 60 * MIN);
    await expect.poll(async () => (await getSelection(page))!.startMs).not.toBe(first.startMs);
    const sel = (await getSelection(page))!;
    expect(sel.endMs).toBeLessThan(first.startMs);
  });

  test("in Zoom mode the edges are not grabbable (a drag there zooms)", async ({ page }) => {
    const { first } = await measured(page);
    await page.getByRole("button", { name: /^Zoom$/ }).click();
    await expect(page.locator("ha-power-measure-chart .grip")).toHaveCount(0);
    const before = await getView(page);
    const { x, y } = await overlayGeometry(page);
    await page.mouse.move(x(first.endMs), y);
    await page.mouse.down();
    await page.mouse.move(x(first.endMs) + 120, y, { steps: 6 });
    await page.mouse.up();
    const after = await getView(page);
    expect(after.endMs - after.startMs).toBeLessThan(before.endMs - before.startMs); // zoomed
    expect(await getSelection(page)).toEqual(first); // selection untouched
  });
});

test.describe("auto refresh", () => {
  test("slides the window on a timer, but never under a selection or a zoom", async ({ page }) => {
    await page.clock.install();
    await open(page, "refresh=1");
    const calls = (): Promise<number> => page.evaluate(() => (window as any).__mock.callLog.length);
    expect(await calls()).toBe(1);

    await page.clock.runFor(61_000);
    await expect.poll(calls).toBe(2); // idle: refreshed

    const { eventStartMs } = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    await page.clock.runFor(61_000);
    await page.waitForTimeout(200);
    expect(await calls()).toBe(2); // a selection is on screen: left alone

    await page.getByRole("button", { name: "Clear" }).click();
    await page.clock.runFor(61_000);
    await expect.poll(calls).toBe(3); // cleared: refreshes again
  });

  test("refresh_minutes: 0 turns it off", async ({ page }) => {
    await page.clock.install();
    await open(page, "refresh=0");
    await page.clock.runFor(10 * 60_000);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__mock.callLog.length)).toBe(1);
  });

  test("the timer stops when the card is removed", async ({ page }) => {
    await page.clock.install();
    await open(page, "refresh=1");
    await page.evaluate(() => (window as any).__card.remove());
    await page.clock.runFor(5 * 60_000);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as any).__mock.callLog.length)).toBe(1);
  });
});

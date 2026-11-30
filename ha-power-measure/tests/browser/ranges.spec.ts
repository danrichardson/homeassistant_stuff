import { expect, test, type Page } from "@playwright/test";
import { expectedKwh, MIN, type MinuteSample } from "../../dev/synthetic";
import { addDrag, dragWith, getSelections, getViewOf, plotGeometry, zoomDrag } from "./gestures";

// Several measured ranges, the right/middle buttons, wheel zoom and pan. Local demo,
// SYNTHETIC data only (not a live Home Assistant).

const GRID = "sensor.synthetic_power_minute_average";
const SOLAR = "sensor.synthetic_solar_input";

interface Mock {
  samples: MinuteSample[];
  all: Record<string, MinuteSample[]>;
  eventStartMs: number;
}

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
}
const getMock = (page: Page): Promise<Mock> =>
  page.evaluate(() => {
    const m = (window as any).__mock;
    return { samples: m.samples, all: m.all, eventStartMs: m.eventStartMs };
  });
const bands = (page: Page) => page.locator("ha-power-measure-chart .band.measure");
const tabs = (page: Page) => page.locator("ha-power-measure-chart .tab");
const energy = async (page: Page): Promise<number> =>
  Number((await page.locator(".metric .value").first().innerText()).replace(/[^0-9.\-]/g, ""));
const rowKwh = async (page: Page, name: string): Promise<number> =>
  Number((await page.locator("table.multi tbody tr", { hasText: name }).locator("td").nth(1).innerText()).replace(/[^0-9.\-]/g, ""));
const sum = (samples: MinuteSample[], ranges: Array<{ startMs: number; endMs: number }>): number =>
  ranges.reduce((t, r) => t + expectedKwh(samples, r.startMs, r.endMs), 0);

/** Two ranges: one around the event (plain drag), one earlier in the evening (Ctrl + drag). */
async function twoRanges(page: Page, query = "") {
  await open(page, query);
  const mock = await getMock(page);
  await dragWith(page, mock.eventStartMs, mock.eventStartMs + 55 * MIN);
  await expect(page.locator(".result")).toBeVisible();
  await addDrag(page, mock.eventStartMs - 180 * MIN, mock.eventStartMs - 120 * MIN);
  await expect.poll(async () => (await getSelections(page)).length).toBe(2);
  return mock;
}

test.describe("measuring several ranges", () => {
  test("Ctrl + drag adds a range; the result is the sum of both, measured from the data", async ({ page }) => {
    const { samples } = await twoRanges(page);
    const sels = await getSelections(page);
    expect(sels[0]!.startMs).toBeLessThan(sels[1]!.startMs); // sorted in time
    await expect(bands(page)).toHaveCount(2);
    await expect(page.locator(".result .range")).toHaveText("2 ranges");
    await expect.poll(async () => Math.abs((await energy(page)) - sum(samples, sels))).toBeLessThan(0.011);
    // each range on its own is smaller than the total
    expect(expectedKwh(samples, sels[0]!.startMs, sels[0]!.endMs)).toBeLessThan(sum(samples, sels));
  });

  test("the (i) does not repeat the ranges: Compare has each range with its own energy", async ({ page }) => {
    const { samples } = await twoRanges(page);
    const sels = await getSelections(page);
    await page.locator(".result button.info").first().hover();
    const tip = page.locator(".result .tip");
    await expect(tip).toBeVisible();
    await expect(tip).not.toContainText("Range 1");
    await expect(tip).not.toContainText(/\d:\d\d [AP]M/); // no times: the head and the bands have them
    await page.getByRole("button", { name: "Compare", exact: true }).click();
    const first = expectedKwh(samples, sels[0]!.startMs, sels[0]!.endMs);
    await expect(page.locator("table.compare tbody tr").first()).toContainText(first.toFixed(2));
  });

  test("Shift + drag also adds", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await dragWith(page, eventStartMs - 180 * MIN, eventStartMs - 120 * MIN, "left", ["Shift"]);
    await expect.poll(async () => (await getSelections(page)).length).toBe(2);
  });

  test("a plain drag replaces everything again", async ({ page }) => {
    const { eventStartMs } = await twoRanges(page);
    await dragWith(page, eventStartMs + 120 * MIN, eventStartMs + 150 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(1);
    await expect(bands(page)).toHaveCount(1);
  });

  test("an added range that overlaps an existing one merges into it (no double counting)", async ({ page }) => {
    await open(page);
    const { samples, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await addDrag(page, eventStartMs + 30 * MIN, eventStartMs + 90 * MIN);
    await expect.poll(async () => (await getSelections(page))[0]?.endMs).toBeGreaterThan(eventStartMs + 80 * MIN);
    const sels = await getSelections(page);
    expect(sels).toHaveLength(1);
    await expect(bands(page)).toHaveCount(1);
    await expect.poll(async () => Math.abs((await energy(page)) - expectedKwh(samples, sels[0]!.startMs, sels[0]!.endMs))).toBeLessThan(0.011);
  });

  test("numbered tabs appear only with several ranges; clicking one removes it", async ({ page }) => {
    const { samples } = await twoRanges(page);
    await expect(tabs(page)).toHaveCount(2);
    await expect(tabs(page).nth(0)).toContainText("1");
    await expect(tabs(page).nth(1)).toContainText("2");
    const [keep, drop] = await getSelections(page);
    const box = (await tabs(page).nth(0).boundingBox())!;
    await page.mouse.click(box.x + 8, box.y + box.height / 2); // the number of tab 1: the whole tab removes it, not only the x
    await expect.poll(async () => (await getSelections(page)).length).toBe(1);
    expect(await getSelections(page)).toEqual([drop]);
    expect(keep).not.toEqual(drop);
    await expect(tabs(page)).toHaveCount(0); // a single band has no tab
    await expect.poll(async () => Math.abs((await energy(page)) - expectedKwh(samples, drop!.startMs, drop!.endMs))).toBeLessThan(0.011);
  });

  test("removing the last remaining range is not possible by x (Clear does that)", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(tabs(page)).toHaveCount(0);
  });

  test("the + button arms exactly one add (for touch, where there is no Ctrl key)", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    const plus = page.getByRole("button", { name: "Add a range" });
    await expect(plus).toHaveAttribute("aria-pressed", "false");
    await plus.click();
    await expect(plus).toHaveAttribute("aria-pressed", "true");
    await dragWith(page, eventStartMs - 180 * MIN, eventStartMs - 120 * MIN); // no modifier key
    await expect.poll(async () => (await getSelections(page)).length).toBe(2);
    await expect(plus).toHaveAttribute("aria-pressed", "false"); // one-shot
    await dragWith(page, eventStartMs + 100 * MIN, eventStartMs + 130 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(1); // back to replacing
  });

  test("Escape disarms the + first, then clears; Clear removes every range", async ({ page }) => {
    const { eventStartMs } = await twoRanges(page);
    void eventStartMs;
    const plus = page.getByRole("button", { name: "Add a range" });
    await plus.click();
    await plus.focus();
    await page.keyboard.press("Escape");
    await expect(plus).toHaveAttribute("aria-pressed", "false");
    expect((await getSelections(page)).length).toBe(2);
    await page.keyboard.press("Escape");
    await expect(page.locator(".result")).toHaveCount(0);
    expect(await getSelections(page)).toEqual([]);

    await twoRanges(page);
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(bands(page)).toHaveCount(0);
    await expect(page.locator(".result")).toHaveCount(0);
  });

  test("dragging an edge of one band changes only that band", async ({ page }) => {
    await twoRanges(page);
    const [first, second] = await getSelections(page);
    const { x, y } = await plotGeometry(page);
    await page.mouse.move(x(second!.endMs), y);
    await page.mouse.down();
    await page.mouse.move(x(second!.endMs) + 20, y, { steps: 5 });
    await page.mouse.move(x(second!.endMs) + 50, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await getSelections(page))[1]!.endMs).toBeGreaterThan(second!.endMs);
    const after = await getSelections(page);
    expect(after[0]).toEqual(first);
    expect(after[1]!.startMs).toBe(second!.startMs);
  });

  test("with several series each row is the sum of its OWN ranges; nothing is added across series", async ({ page }) => {
    await twoRanges(page, "scenario=multi");
    const { all } = await getMock(page);
    const sels = await getSelections(page);
    await expect(page.locator("table.multi")).toBeVisible();
    await expect.poll(async () => Math.abs((await rowKwh(page, "Grid Use")) - sum(all[GRID]!, sels))).toBeLessThan(0.011);
    await expect.poll(async () => Math.abs((await rowKwh(page, "Solar Input")) - sum(all[SOLAR]!, sels))).toBeLessThan(0.011);
    await expect(page.getByText(/total/i)).toHaveCount(0);
    await expect(page.locator("table.multi tbody tr")).toHaveCount(4);
    await expect(page.locator(".result .range")).toHaveText("2 ranges");
  });
});

test.describe("zoom and pan buttons", () => {
  test("right-drag zooms without touching the measured ranges", async ({ page }) => {
    const { eventStartMs } = await twoRanges(page);
    const before = await getSelections(page);
    const full = await getViewOf(page);
    await zoomDrag(page, eventStartMs - 200 * MIN, eventStartMs + 100 * MIN);
    const view = await getViewOf(page);
    expect(view.endMs - view.startMs).toBeLessThan((full.endMs - full.startMs) / 3);
    expect(await getSelections(page)).toEqual(before);
    await expect(page.getByRole("button", { name: "Zoom out" })).toBeVisible();
  });

  test("a middle-button drag pans the zoomed view, keeping its length", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await zoomDrag(page, eventStartMs - 120 * MIN, eventStartMs + 120 * MIN);
    const zoomed = await getViewOf(page);
    const { box, y } = await plotGeometry(page);
    await page.mouse.move(box.x + box.width * 0.6, y);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(box.x + box.width * 0.5, y, { steps: 6 });
    await page.mouse.move(box.x + box.width * 0.4, y, { steps: 6 });
    await page.mouse.up({ button: "middle" });
    await expect.poll(async () => (await getViewOf(page)).startMs).not.toBe(zoomed.startMs);
    const panned = await getViewOf(page);
    expect(panned.endMs - panned.startMs).toBe(zoomed.endMs - zoomed.startMs);
    // dragged 20% of the plot to the left: the window moved 20% of its length later in time
    const expected = 0.2 * (zoomed.endMs - zoomed.startMs);
    expect(Math.abs(panned.startMs - zoomed.startMs - expected)).toBeLessThan(0.02 * (zoomed.endMs - zoomed.startMs));
    await noPanSelection(page);
  });

  test("Ctrl + wheel zooms about the pointer; a plain wheel is left for the page to scroll", async ({ page }) => {
    await open(page);
    const full = await getViewOf(page);
    const { box, y } = await plotGeometry(page);
    const px = box.x + box.width * 0.25;
    await page.mouse.move(px, y);
    await page.mouse.wheel(0, -300); // plain wheel: nothing happens to the chart
    await page.waitForTimeout(100);
    expect(await getViewOf(page)).toEqual(full);

    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -400);
    await page.keyboard.up("Control");
    await expect.poll(async () => { const v = await getViewOf(page); return v.endMs - v.startMs; }).toBeLessThan(full.endMs - full.startMs);
    const zoomed = await getViewOf(page);
    // the instant that was under the pointer is still (about) under it
    const t = full.startMs + 0.25 * (full.endMs - full.startMs);
    const fractionAfter = (t - zoomed.startMs) / (zoomed.endMs - zoomed.startMs);
    expect(Math.abs(fractionAfter - 0.25)).toBeLessThan(0.02);
  });

  test("Shift + wheel pans a zoomed view and does nothing when not zoomed", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const full = await getViewOf(page);
    const { box, y } = await plotGeometry(page);
    await page.mouse.move(box.x + box.width / 2, y);
    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 200);
    await page.keyboard.up("Shift");
    await page.waitForTimeout(100);
    expect(await getViewOf(page)).toEqual(full); // nothing to pan

    await zoomDrag(page, eventStartMs - 120 * MIN, eventStartMs + 120 * MIN);
    const zoomed = await getViewOf(page);
    await page.mouse.move(box.x + box.width / 2, y);
    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 200);
    await page.keyboard.up("Shift");
    await expect.poll(async () => (await getViewOf(page)).startMs).toBeGreaterThan(zoomed.startMs);
    const moved = await getViewOf(page);
    expect(moved.endMs - moved.startMs).toBe(zoomed.endMs - zoomed.startMs);
  });
});

async function noPanSelection(page: Page): Promise<void> {
  expect(await getSelections(page)).toEqual([]); // panning never makes or changes a selection
}

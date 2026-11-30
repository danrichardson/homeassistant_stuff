import { expect, test, type Page } from "@playwright/test";
import { expectedKwh, MIN, type MinuteSample } from "../../dev/synthetic";
import { addDrag, dragWith, getSelections, getViewOf, plotGeometry, zoomDrag } from "./gestures";

// Typed times and the chart bands stay in step; a tab removes its range; zoom steps back one level;
// several ranges can be compared side by side. Local demo, SYNTHETIC data only.

const GRID = "sensor.synthetic_power_minute_average";
const SOLAR = "sensor.synthetic_solar_input";
const HOUR = 60 * MIN;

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
const getWindow = (page: Page): Promise<{ startMs: number; endMs: number }> => page.evaluate(() => (window as any).__card._window);
const num = (text: string): number => Number(text.replace(/[^0-9.\-]/g, ""));

/** A time as a datetime-local field holds it (browser's own zone, no seconds when they are 00). */
const local = (page: Page, ms: number): Promise<string> =>
  page.evaluate((t) => {
    const d = new Date(t);
    const p = (n: number): string => String(n).padStart(2, "0");
    const s = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    return s.replace(/:00$/, "");
  }, ms);
/** The instant a field value means (browser's own zone). */
const instant = (page: Page, value: string): Promise<number> => page.evaluate((v) => new Date(v).getTime(), value);

const timesToggle = (page: Page) => page.getByRole("button", { name: "Enter times" });
const startField = (page: Page, row = 0) => page.locator(".manual .mrow").nth(row).locator('input[name="start"]');
const endField = (page: Page, row = 0) => page.locator(".manual .mrow").nth(row).locator('input[name="end"]');
const tabs = (page: Page) => page.locator("ha-power-measure-chart .tab");
const zoomOut = (page: Page) => page.getByRole("button", { name: "Zoom out" });
const compareButton = (page: Page) => page.getByRole("button", { name: "Compare", exact: true });
const totalButton = (page: Page) => page.getByRole("button", { name: "Add up", exact: true });

async function twoRanges(page: Page, query = "") {
  await open(page, query);
  const mock = await getMock(page);
  await dragWith(page, mock.eventStartMs, mock.eventStartMs + 55 * MIN);
  await expect(page.locator(".result")).toBeVisible();
  await addDrag(page, mock.eventStartMs - 180 * MIN, mock.eventStartMs - 120 * MIN);
  await expect.poll(async () => (await getSelections(page)).length).toBe(2);
  return mock;
}

test.describe("typed times and the bands stay in step", () => {
  test("measuring, resizing and sliding a band change the typed times", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await timesToggle(page).click();
    await expect(startField(page)).toHaveValue(""); // nothing selected yet
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    const first = (await getSelections(page))[0]!;
    await expect(startField(page)).toHaveValue(await local(page, first.startMs));
    await expect(endField(page)).toHaveValue(await local(page, first.endMs));

    // resize the end edge
    const { x, y } = await plotGeometry(page);
    await page.mouse.move(x(first.endMs), y);
    await page.mouse.down();
    await page.mouse.move(x(first.endMs) + 20, y, { steps: 4 });
    await page.mouse.move(x(first.endMs) + 60, y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await getSelections(page))[0]!.endMs).toBeGreaterThan(first.endMs);
    const grown = (await getSelections(page))[0]!;
    await expect(endField(page)).toHaveValue(await local(page, grown.endMs));
    await expect(startField(page)).toHaveValue(await local(page, grown.startMs));

    // slide the whole band with its handle
    const h = (await page.locator("ha-power-measure-chart .handle rect").boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2 + 40, h.y + h.height / 2, { steps: 5 });
    await page.mouse.move(h.x + h.width / 2 + 90, h.y + h.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await getSelections(page))[0]!.startMs).toBeGreaterThan(grown.startMs);
    const slid = (await getSelections(page))[0]!;
    await expect(startField(page)).toHaveValue(await local(page, slid.startMs));
    await expect(endField(page)).toHaveValue(await local(page, slid.endMs));
  });

  test("typing a time moves the band; the other end keeps its exact milliseconds", async ({ page }) => {
    await open(page);
    const { samples, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await timesToggle(page).click();
    const before = (await getSelections(page))[0]!;
    const typed = await local(page, before.startMs - 20 * MIN);
    await startField(page).fill(typed);
    const want = await instant(page, typed);
    await expect.poll(async () => (await getSelections(page))[0]!.startMs).toBe(want);
    const after = (await getSelections(page))[0]!;
    expect(after.endMs).toBe(before.endMs); // untouched: not rounded to the field's whole seconds
    // and the numbers follow
    await expect
      .poll(async () => Math.abs(num(await page.locator(".metric .value").first().innerText()) - expectedKwh(samples, after.startMs, after.endMs)))
      .toBeLessThan(0.011);
    // the band on the chart is where the typed time says
    const { x } = await plotGeometry(page);
    const band = (await page.locator("ha-power-measure-chart .band.measure").first().boundingBox())!;
    expect(Math.abs(band.x - x(after.startMs))).toBeLessThan(1.5);
  });

  test("a range typed outside the zoomed view brings the view along (slides, or zooms out for a long one)", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await zoomDrag(page, eventStartMs - 30 * MIN, eventStartMs + 90 * MIN);
    const zoomed = await getViewOf(page);
    await timesToggle(page).click();

    // 1 hour, five hours earlier: fits the 2 h view, so the view slides there and keeps its length
    await startField(page).fill(await local(page, eventStartMs - 5 * HOUR));
    await endField(page).fill(await local(page, eventStartMs - 4 * HOUR));
    await expect.poll(async () => (await getSelections(page)).length).toBe(1);
    await expect.poll(async () => (await getViewOf(page)).startMs).toBeLessThan(zoomed.startMs);
    let sel = (await getSelections(page))[0]!;
    let view = await getViewOf(page);
    expect(view.startMs).toBeLessThanOrEqual(sel.startMs);
    expect(view.endMs).toBeGreaterThanOrEqual(sel.endMs);
    expect(view.endMs - view.startMs).toBe(zoomed.endMs - zoomed.startMs);

    // a 9 hour range is longer than the view: the chart zooms out to show all of it
    await startField(page).fill(await local(page, eventStartMs - 8 * HOUR));
    await endField(page).fill(await local(page, eventStartMs + 1 * HOUR));
    await expect.poll(async () => (await getSelections(page))[0]!.endMs - (await getSelections(page))[0]!.startMs).toBe(9 * HOUR);
    sel = (await getSelections(page))[0]!;
    await expect.poll(async () => { const v = await getViewOf(page); return v.endMs - v.startMs; }).toBeGreaterThan(9 * HOUR);
    view = await getViewOf(page);
    expect(view.startMs).toBeLessThanOrEqual(sel.startMs);
    expect(view.endMs).toBeGreaterThanOrEqual(sel.endMs);
    await expect(page.locator("ha-power-measure-chart .band.measure")).toHaveCount(1);
  });

  test("times before the loaded history are pulled back to it, and the fields say so; nothing inside is an error", async ({ page }) => {
    await open(page);
    const win = await getWindow(page);
    await timesToggle(page).click();
    await startField(page).fill(await local(page, win.startMs - 5 * HOUR));
    await endField(page).fill(await local(page, win.startMs + 2 * HOUR));
    await expect.poll(async () => (await getSelections(page))[0]?.startMs).toBe(win.startMs);
    await expect(startField(page)).toHaveValue(await local(page, win.startMs));

  });

  test("a range wholly before the loaded history is refused with a message", async ({ page }) => {
    await open(page);
    const win = await getWindow(page);
    await timesToggle(page).click();
    await startField(page).fill(await local(page, win.startMs - 9 * HOUR));
    await endField(page).fill(await local(page, win.startMs - 8 * HOUR));
    await expect(page.getByRole("alert")).toContainText("Outside the chart");
    expect(await getSelections(page)).toEqual([]); // nothing was measured
  });

  test("an end before the start is refused with a message, not silently swapped", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await timesToggle(page).click();
    await startField(page).fill(await local(page, eventStartMs + HOUR));
    await endField(page).fill(await local(page, eventStartMs));
    await expect(page.getByRole("alert")).toContainText("end must be after the start");
    expect(await getSelections(page)).toEqual([]);
  });

  test("with several ranges there is a numbered Start / End row for each, matching the tabs", async ({ page }) => {
    await twoRanges(page);
    await timesToggle(page).click();
    await expect(page.locator(".manual .mrow")).toHaveCount(2);
    const [a, b] = await getSelections(page);
    await expect(startField(page, 0)).toHaveValue(await local(page, a!.startMs));
    await expect(endField(page, 1)).toHaveValue(await local(page, b!.endMs));
    await expect(page.locator(".manual .mrow .badge")).toHaveText(["1", "2"]);

    // editing row 2 changes only the second band
    const typed = await local(page, b!.endMs + 20 * MIN);
    await endField(page, 1).fill(typed);
    const want = await instant(page, typed);
    await expect.poll(async () => (await getSelections(page))[1]!.endMs).toBe(want);
    expect((await getSelections(page))[0]).toEqual(a);

    // removing a band removes its row
    const box = (await tabs(page).nth(0).boundingBox())!;
    await page.mouse.click(box.x + 8, box.y + box.height / 2);
    await expect(page.locator(".manual .mrow")).toHaveCount(1);
  });
});

test.describe("tabs", () => {
  test("clicking anywhere on a tab removes that range (the number, as well as the x)", async ({ page }) => {
    await twoRanges(page);
    const sels = await getSelections(page);
    const box = (await tabs(page).nth(1).boundingBox())!;
    await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2); // the x of tab 2
    await expect.poll(async () => (await getSelections(page)).length).toBe(1);
    expect(await getSelections(page)).toEqual([sels[0]]);
  });

  test("the pointer turns into a hand over a tab", async ({ page }) => {
    await twoRanges(page);
    const box = (await tabs(page).nth(0).boundingBox())!;
    await page.mouse.move(box.x + 8, box.y + box.height / 2);
    await expect(page.locator("ha-power-measure-chart .overlay")).toHaveClass(/remove/);
    await expect(page.locator("ha-power-measure-chart .tab.hot")).toHaveCount(1);
  });
});

test.describe("zoom steps back one level at a time", () => {
  test("the zoom-out button returns to the previous zoom, then to everything", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const full = await getViewOf(page);
    await zoomDrag(page, eventStartMs - 3 * HOUR, eventStartMs + 3 * HOUR);
    const first = await getViewOf(page);
    await zoomDrag(page, first.startMs + (first.endMs - first.startMs) * 0.3, first.startMs + (first.endMs - first.startMs) * 0.6);
    const second = await getViewOf(page);
    expect(second.endMs - second.startMs).toBeLessThan((first.endMs - first.startMs) / 2);

    await zoomOut(page).click();
    expect(await getViewOf(page)).toEqual(first); // the previous zoom, not everything
    await expect(zoomOut(page)).toBeVisible();
    await zoomOut(page).click();
    expect(await getViewOf(page)).toEqual(full);
    await expect(zoomOut(page)).toHaveCount(0);
  });

  test("a right-click without a zone does the same, in Measure mode", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const full = await getViewOf(page);
    await zoomDrag(page, eventStartMs - 3 * HOUR, eventStartMs + 3 * HOUR);
    const first = await getViewOf(page);
    await zoomDrag(page, first.startMs + (first.endMs - first.startMs) * 0.3, first.startMs + (first.endMs - first.startMs) * 0.6);
    const { box, y } = await plotGeometry(page);
    await page.mouse.click(box.x + box.width / 2, y, { button: "right" });
    expect(await getViewOf(page)).toEqual(first);
    await page.mouse.click(box.x + box.width / 2, y, { button: "right" });
    expect(await getViewOf(page)).toEqual(full);
    await page.mouse.click(box.x + box.width / 2, y, { button: "right" }); // nothing left to undo
    expect(await getViewOf(page)).toEqual(full);
    expect(await getSelections(page)).toEqual([]); // a click measures nothing
  });

  test("in Zoom mode a plain click zooms back out, and a left drag still zooms in", async ({ page }) => {
    await open(page, "mode=zoom");
    const { eventStartMs } = await getMock(page);
    const full = await getViewOf(page);
    await dragWith(page, eventStartMs - 3 * HOUR, eventStartMs + 3 * HOUR);
    await expect(zoomOut(page)).toBeVisible();
    const { box, y } = await plotGeometry(page);
    await page.mouse.click(box.x + box.width / 2, y);
    expect(await getViewOf(page)).toEqual(full);
  });

  test("a measured selection survives every step of zooming back", async ({ page }) => {
    const { eventStartMs } = await twoRanges(page);
    const sels = await getSelections(page);
    await zoomDrag(page, eventStartMs - 4 * HOUR, eventStartMs + 2 * HOUR);
    await zoomOut(page).click();
    expect(await getSelections(page)).toEqual(sels);
  });

  test("double-click still shows everything at once", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const full = await getViewOf(page);
    await zoomDrag(page, eventStartMs - 3 * HOUR, eventStartMs + 3 * HOUR);
    const first = await getViewOf(page);
    await zoomDrag(page, first.startMs + (first.endMs - first.startMs) * 0.3, first.startMs + (first.endMs - first.startMs) * 0.6);
    const { box, y } = await plotGeometry(page);
    await page.mouse.dblclick(box.x + box.width / 2, y);
    await expect.poll(async () => getViewOf(page)).toEqual(full);
  });
});

test.describe("several ranges: Add up or Compare", () => {
  test("the toggle exists only with several ranges and starts on Add up", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".result")).toBeVisible();
    await expect(compareButton(page)).toHaveCount(0);
    await addDrag(page, eventStartMs - 180 * MIN, eventStartMs - 120 * MIN);
    await expect(compareButton(page)).toBeVisible();
    await expect(totalButton(page)).toHaveAttribute("aria-pressed", "true");
    await expect(compareButton(page)).toHaveAttribute("aria-pressed", "false");
  });

  test("one series: Compare gives a row per range, each measured on its own", async ({ page }) => {
    const { samples } = await twoRanges(page);
    const sels = await getSelections(page);
    const total = expectedKwh(samples, sels[0]!.startMs, sels[0]!.endMs) + expectedKwh(samples, sels[1]!.startMs, sels[1]!.endMs);
    await expect.poll(async () => Math.abs(num(await page.locator(".metric .value").first().innerText()) - total)).toBeLessThan(0.011);

    await compareButton(page).click();
    await expect(page.locator(".metric")).toHaveCount(0);
    const rows = page.locator("table.compare tbody tr");
    await expect(rows).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      const want = expectedKwh(samples, sels[i]!.startMs, sels[i]!.endMs);
      await expect.poll(async () => Math.abs(num(await rows.nth(i).locator("td").nth(1).innerText()) - want)).toBeLessThan(0.011);
    }
    await expect(page.locator("table.compare tbody .badge")).toHaveText(["1", "2"]);

    await totalButton(page).click(); // and back
    await expect(page.locator("table.compare")).toHaveCount(0);
    await expect.poll(async () => Math.abs(num(await page.locator(".metric .value").first().innerText()) - total)).toBeLessThan(0.011);
  });

  test("several series: a row per series, a column group per range, nothing summed across series", async ({ page }) => {
    await twoRanges(page, "scenario=multi");
    const { all } = await getMock(page);
    const sels = await getSelections(page);
    await compareButton(page).click();
    const grid = page.locator("table.compare tbody tr", { hasText: "Grid Use" });
    const solar = page.locator("table.compare tbody tr", { hasText: "Solar Input" });
    await expect(page.locator("table.compare tbody tr")).toHaveCount(4);
    await expect(page.locator("table.compare thead .badge")).toHaveText(["1", "2"]);
    // cells: name, then [energy, average] for range 1, then [energy, average] for range 2
    for (let j = 0; j < 2; j++) {
      const range = sels[j]!;
      await expect
        .poll(async () => Math.abs(num(await grid.locator("td").nth(1 + 2 * j).innerText()) - expectedKwh(all[GRID]!, range.startMs, range.endMs)))
        .toBeLessThan(0.011);
      await expect
        .poll(async () => Math.abs(num(await solar.locator("td").nth(1 + 2 * j).innerText()) - expectedKwh(all[SOLAR]!, range.startMs, range.endMs)))
        .toBeLessThan(0.011);
    }
    // the choice sticks while the ranges change
    await page.getByRole("button", { name: "Clear" }).click();
    await twoRangesAgain(page);
    await expect(page.locator("table.compare")).toBeVisible();
  });

  test("many ranges scroll inside the frame; the page itself never scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 420, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 40 * MIN);
    for (let i = 1; i <= 3; i++) await addDrag(page, eventStartMs - i * 150 * MIN, eventStartMs - i * 150 * MIN + 50 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(4);
    await compareButton(page).click();
    const scroller = page.locator(".result .scroll");
    await expect(scroller).toBeVisible();
    const m = await scroller.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(m.scroll).toBeGreaterThan(m.client); // it scrolls...
    const page_ = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
    expect(page_.doc).toBeLessThanOrEqual(page_.win); // ...and the page does not
    // the series names stay put (sticky) while the numbers scroll
    await scroller.evaluate((el) => (el.scrollLeft = 200));
    const name = (await page.locator("table.compare tbody td.name").first().boundingBox())!;
    const frame = (await scroller.boundingBox())!;
    expect(Math.abs(name.x - frame.x)).toBeLessThan(2);
  });
});

async function twoRangesAgain(page: Page): Promise<void> {
  const { eventStartMs } = await getMock(page);
  await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
  await addDrag(page, eventStartMs - 180 * MIN, eventStartMs - 120 * MIN);
  await expect.poll(async () => (await getSelections(page)).length).toBe(2);
}

test.describe("the result table is readable", () => {
  test("on a wide card the panel does not stretch across the screen", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    const chart = (await page.locator("ha-power-measure-chart").boundingBox())!;
    const result = (await page.locator(".result").boundingBox())!;
    expect(chart.width).toBeGreaterThan(900);
    expect(result.width).toBeLessThanOrEqual(721);
  });

  test("on a narrow card a long name is cut or becomes its dot; hovering the dot names the series", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    const row = page.locator("table.multi tbody tr", { hasText: "Power Draw" }); // the name is there for screen readers too
    await expect(row).toBeVisible();
    expect(await fitFlags(page)).not.toEqual([]); // something had to give
    const dot = row.locator("button.dotbtn");
    await expect(dot).toHaveAttribute("aria-label", "Power Draw (Grid to AC500)");
    await dot.hover();
    await expect(page.locator(".result .tip")).toContainText("Power Draw (Grid to AC500)");
    // the numbers are all inside the frame, and the page does not scroll sideways
    const frame = (await page.locator(".result .scroll").boundingBox())!;
    const cells = row.locator("td.num");
    for (let i = 0; i < (await cells.count()); i++) {
      const b = (await cells.nth(i).boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
    }
    const doc = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
    expect(doc.doc).toBeLessThanOrEqual(doc.win);
  });

  test("a very long name on a roomy card is cut short, with the whole name on hover", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, "scenario=multi");
    await page.evaluate(() => {
      const card = (window as any).__card;
      const series = card._config.series.map((x: any, i: number) => ({
        entity: x.entity,
        color: x.color,
        name: i === 1 ? "Power Draw from the Grid into the AC500 Inverter Charger (basement)" : x.name,
      }));
      card.setConfig({ type: "custom:ha-power-measure-card", title: "Energy", hours: 24, series });
    });
    await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    const nm = page.locator("table.multi .nm", { hasText: "Power Draw from" });
    await nm.hover();
    await expect(nm).toHaveAttribute("title", /basement/);
    expect(await nm.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true); // cut short
  });
});

test.describe("Add up and Compare are one table", () => {
  test("switching keeps the name column and the first numbers where they were; only columns are added on the right", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await twoRanges(page, "scenario=multi");
    const cell = (sel: string) => page.locator(sel).first();
    const before = {
      table: (await cell("table.multi").boundingBox())!,
      name: (await cell("table.multi tbody td.name").boundingBox())!,
      first: (await cell("table.multi tbody td.num").boundingBox())!,
      rows: await page.locator("table.multi tbody tr").count(),
      rowH: (await cell("table.multi tbody tr").boundingBox())!.height,
    };
    await compareButton(page).click();
    await expect(page.locator("table.compare")).toBeVisible();
    const after = {
      table: (await cell("table.multi").boundingBox())!,
      name: (await cell("table.multi tbody td.name").boundingBox())!,
      first: (await cell("table.multi tbody td.num").boundingBox())!,
      rows: await page.locator("table.multi tbody tr").count(),
      rowH: (await cell("table.multi tbody tr").boundingBox())!.height,
    };
    expect(after.table.x).toBe(before.table.x); // same left edge
    expect(after.table.y).toBe(before.table.y); // same top: nothing below or above jumped
    expect(after.name.width).toBe(before.name.width);
    expect(after.first.x).toBe(before.first.x); // the first figure of each row is where it was
    expect(after.rows).toBe(before.rows);
    expect(after.rowH).toBe(before.rowH);
    expect(after.table.width).toBeGreaterThan(before.table.width); // the extra range columns come in on the right
  });

  test("on a wide card the numbers sit next to their names", async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await twoRanges(page, "scenario=multi");
    const table = (await page.locator("table.multi").boundingBox())!;
    expect(table.width).toBeLessThan(560); // not stretched across the card
    const name = (await page.locator("table.multi tbody td.name").first().boundingBox())!;
    const num = (await page.locator("table.multi tbody td.num").first().boundingBox())!;
    expect(num.x - (name.x + name.width)).toBeLessThan(40);
  });

  test("two ranges of four series fit a phone without scrolling, as dots and numbered pills", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await twoRanges(page, "scenario=multi");
    await compareButton(page).click();
    const m = await page.locator(".result .scroll").evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(m.scroll).toBeLessThanOrEqual(m.client + 1);
    await expect(page.locator("table.compare thead button.badge")).toHaveCount(2);
    await expect(page.locator("table.compare tbody button.dotbtn")).toHaveCount(4);
    // hover a numbered pill: the tooltip carries what the head dropped (the times when only the pill is left)
    const dropped = ((await page.locator("table.compare").getAttribute("data-fit")) ?? "").split(" ");
    await page.locator("table.compare thead button.badge").first().hover();
    await expect(page.locator(".result .tip")).toContainText(dropped.includes("fq") ? /\d+:\d\d [AP]M/ : /\d+ (h|min)/);
  });

  test("the card shows everything again when it grows, and gives things up when it shrinks", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await twoRanges(page, "scenario=multi");
    expect(await fitFlags(page)).not.toEqual([]);
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect.poll(async () => fitFlags(page)).toEqual([]);
    await expect(page.locator("table.multi .nm").first()).toBeVisible();
    await page.setViewportSize({ width: 390, height: 900 });
    await expect.poll(async () => (await fitFlags(page)).length).toBeGreaterThan(0);
  });

  test("a single range keeps a plain table without a group header row", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    await expect(page.locator("table.multi thead tr")).toHaveCount(1);
    await expect(compareButton(page)).toHaveCount(0);
  });
});


const COST: Record<string, number> = { fd: 1, fn: 2, fr: 2, fs: 3, fu: 4, ff: 4, fp: 6, fq: 6 };
/** What the card has given up to fit, as the moves it names (see _fitTable). */
const fitFlags = async (page: Page): Promise<string[]> =>
  (await page.locator("table.ranges").first().getAttribute("data-fit"))!.split(" ").filter(Boolean);
const fitCost = (flags: string[]): number => flags.reduce((t, f) => t + (COST[f] ?? 0), 0);
const scrollOver = (page: Page): Promise<number> =>
  page.locator(".result .scroll").evaluate((el) => (el.querySelector("table") as HTMLElement).offsetWidth - el.clientWidth);

test.describe("fitting the table to the card: as much as fits, never less than it must", () => {
  test("a wide card gives up nothing, and there is no gap between a name and its numbers", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await twoRanges(page, "scenario=multi");
    await compareButton(page).click();
    expect(await fitFlags(page)).toEqual([]);
    await expect(page.locator("table.multi thead .rt-f").first()).toBeVisible(); // full range times
    await expect(page.locator("table.multi thead .dur").first()).toBeVisible(); // and their lengths
    expect(await scrollOver(page)).toBeLessThanOrEqual(0);
  });

  test("as the card narrows it gives up more and more, and does not scroll while it can avoid it", async ({ page }) => {
    await twoRanges(page, "scenario=multi");
    await compareButton(page).click();
    let last = -1;
    const seen: string[] = [];
    for (const width of [1400, 1000, 800, 680, 580, 500, 430, 380, 330]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => scrollOver(page)).toBeLessThanOrEqual(1);
      const flags = await fitFlags(page);
      const cost = fitCost(flags);
      expect(cost, `at ${width}px: ${flags.join(" ")}`).toBeGreaterThanOrEqual(last); // never gives back as it narrows
      last = cost;
      seen.push(flags.join(" ") || "(all)");
    }
    expect(new Set(seen).size).toBeGreaterThanOrEqual(5); // a graded series of steps, not one switch
  });

  test("names stay readable while only units, digits or type can be given up instead", async ({ page }) => {
    await page.setViewportSize({ width: 500, height: 900 });
    await twoRanges(page, "scenario=multi");
    await compareButton(page).click();
    await expect.poll(async () => (await fitFlags(page)).length).toBeGreaterThan(0);
    const solar = page.locator("table.multi tbody tr", { hasText: "Solar Input" }).locator(".nm");
    await expect(solar).toBeVisible();
    expect(await solar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true); // "Solar Input" shown whole
    expect(await fitFlags(page)).not.toContain("fp"); // not collapsed to dots when it did not have to be
  });

  test("a name is cut to the room that is left, with the whole name on its title", async ({ page }) => {
    await page.setViewportSize({ width: 430, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    const flags = await fitFlags(page);
    expect(flags).toContain("fn");
    const nm = page.locator("table.multi tbody tr", { hasText: "Power Draw" }).locator(".nm");
    expect(await nm.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await nm.hover();
    await expect(nm).toHaveAttribute("title", "Power Draw (Grid to AC500)");
    expect(await scrollOver(page)).toBeLessThanOrEqual(1);
  });

  test("the unit moves from the figures into the head when that is what makes it fit", async ({ page }) => {
    await page.setViewportSize({ width: 380, height: 900 });
    await twoRanges(page, "scenario=multi");
    await compareButton(page).click();
    await expect.poll(async () => (await fitFlags(page)).includes("fu")).toBe(true);
    await expect(page.locator("table.multi thead tr.subs th").first()).toHaveText("kWh", { useInnerText: true });
    const cell = page.locator("table.multi tbody tr", { hasText: "Grid Use" }).locator("td.num").first();
    expect(num(await cell.innerText())).toBeGreaterThan(0);
    expect((await cell.innerText()).includes("kWh")).toBe(false);
    // the hover on the head says what it is, now that it shows a unit instead
    await page.locator("table.multi thead tr.subs th").first().hover();
    await expect(page.locator("table.multi thead tr.subs th").first()).toHaveAttribute("title", "Energy");
  });

  test("when nothing fits it scrolls, as little as possible, with everything given up", async ({ page }) => {
    await page.setViewportSize({ width: 330, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 40 * MIN);
    for (let i = 1; i <= 3; i++) await addDrag(page, eventStartMs - i * 150 * MIN, eventStartMs - i * 150 * MIN + 50 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(4);
    await compareButton(page).click();
    await expect.poll(async () => (await fitFlags(page)).length).toBeGreaterThan(4);
    expect([...(await fitFlags(page))].sort()).toEqual(["fd", "ff", "fp", "fq", "fs", "fu"]);
    expect(await scrollOver(page)).toBeGreaterThan(0);
    const doc = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
    expect(doc.doc).toBeLessThanOrEqual(doc.win); // only the table's own frame scrolls
  });

  test("the choice is quick, so resizing stays smooth", async ({ page }) => {
    await page.setViewportSize({ width: 430, height: 900 });
    await twoRanges(page, "scenario=multi");
    await compareButton(page).click();
    const ms = await page.evaluate(() => {
      const card = (window as any).__card;
      let worst = 0;
      for (const w of [300, 360, 420, 480, 540, 600]) {
        card.style.width = `${w}px`;
        card._fitKey = null;
        const t = performance.now();
        card._fitTable();
        worst = Math.max(worst, performance.now() - t);
      }
      card.style.width = "";
      return worst;
    });
    expect(ms).toBeLessThan(120); // typically a few ms; the limit only guards against a search that blows up
  });
});

test.describe("load timing (debug)", () => {
  test("the debug drawer says how long the window took to load, by step", async ({ page }) => {
    await open(page, "debug=1&latency=150");
    const text = await page.locator("pre.debug").innerText();
    const info = JSON.parse(text);
    expect(info.loadTimingMs.rawRequestMs).toBeGreaterThanOrEqual(140); // the demo's simulated 150 ms round trip
    expect(info.loadTimingMs.totalMs).toBeGreaterThanOrEqual(info.loadTimingMs.rawRequestMs);
    expect(info.loadTimingMs.processingMs).toBeGreaterThanOrEqual(0);
    expect(info.loadTimingMs.processingMs).toBeLessThan(500); // the card's own work is small next to the request
  });
});

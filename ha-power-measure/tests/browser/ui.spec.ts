import { expect, test, type Page } from "@playwright/test";
import { expectedKwh, MIN, type MinuteSample } from "../../dev/synthetic";
import { zoomDrag } from "./gestures";

// UI behaviour of the card: clean empty state, slide handle, (i) tooltips, and
// drawing sparse sensors as a held value. Local demo, SYNTHETIC data only.

const GRID = "sensor.synthetic_power_minute_average";

interface Mock {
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
    return { all: m.all, eventStartMs: m.eventStartMs };
  });
const getView = (page: Page): Promise<{ startMs: number; endMs: number }> => page.evaluate(() => (window as any).__card._view);
const getSelection = (page: Page): Promise<{ startMs: number; endMs: number } | null> =>
  page.evaluate(() => (window as any).__card._selections[0] ?? null);

async function geometry(page: Page) {
  const view = await getView(page);
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  return { view, box, x, y: box.y + box.height / 2 };
}
async function dragBetween(page: Page, fromMs: number, toMs: number): Promise<void> {
  const { x, y } = await geometry(page);
  await page.mouse.move(x(fromMs), y);
  await page.mouse.down();
  await page.mouse.move((x(fromMs) + x(toMs)) / 2, y, { steps: 6 });
  await page.mouse.move(x(toMs), y, { steps: 6 });
  await page.mouse.up();
}
const measureButton = (page: Page) => page.getByRole("button", { name: "Measure", exact: true });
const energy = async (page: Page): Promise<number> =>
  Number((await page.locator(".metric .value").first().innerText()).replace(/[^0-9.\-]/g, ""));

/** Zoom to a two-hour window around the event, then measure it (the band is wide enough to have a handle). */
async function zoomedAndMeasured(page: Page) {
  await open(page);
  const mock = await getMock(page);
  await zoomDrag(page, mock.eventStartMs - 30 * MIN, mock.eventStartMs + 90 * MIN); // right button zooms
  await dragBetween(page, mock.eventStartMs, mock.eventStartMs + 55 * MIN);
  await expect(page.locator(".metric .value").first()).toBeVisible();
  return { ...mock, first: (await getSelection(page))! };
}

test.describe("no clutter", () => {
  test("the result box only exists while something is selected", async ({ page }) => {
    await open(page);
    await expect(page.locator(".result")).toHaveCount(0);
    await expect(page.getByText("No range selected yet")).toHaveCount(0);
    const { eventStartMs } = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".result")).toHaveCount(1);
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(page.locator(".result")).toHaveCount(0);
  });

  test("the toolbar is icons only (with labels for screen readers and tooltips)", async ({ page }) => {
    await open(page);
    const buttons = page.locator(".toolbar button");
    await expect(buttons).toHaveCount(3); // zoom, measure, times
    for (const label of ["Zoom", "Measure", "Enter times"]) {
      await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    expect(await page.locator(".toolbar").innerText()).toBe(""); // no visible words
    await expect(page.locator(".toolbar svg")).toHaveCount(3);
  });

  test("the times form is a toggle, hidden by default", async ({ page }) => {
    await open(page);
    await expect(page.locator(".manual")).toHaveCount(0);
    const toggle = page.getByRole("button", { name: "Enter times" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(page.locator(".manual")).toBeVisible();
    await toggle.click();
    await expect(page.locator(".manual")).toHaveCount(0);
  });
});

test.describe("nothing is said twice", () => {
  const twoRangesCompare = async (page: Page, width: number): Promise<void> => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await page.keyboard.down("Control");
    await dragBetween(page, eventStartMs - 300 * MIN, eventStartMs - 200 * MIN);
    await page.keyboard.up("Control");
    await page.getByRole("button", { name: "Compare", exact: true }).click();
    await expect(page.locator("table.compare")).toBeVisible();
  };

  test("with everything on screen, no head, pill, dot or name has a tooltip", async ({ page }) => {
    await twoRangesCompare(page, 1400);
    const tip = page.locator(".result .tip");
    await page.locator("table.compare thead button.badge").first().hover(); // its times and length are beside it
    await expect(tip).toHaveCount(0);
    await page.locator("table.compare tbody button.dotbtn").first().hover(); // its name is beside it
    await expect(tip).toHaveCount(0);
    const head = page.locator("table.compare thead tr.subs th").first();
    await head.hover();
    expect(await head.getAttribute("title")).toBeNull(); // "Energy" over "Energy" says nothing
    const name = page.locator("table.compare tbody .nm").first();
    await name.hover();
    expect(await name.getAttribute("title")).toBeNull();
    await expect(page.locator(".result button.info")).toHaveCount(0); // clean data: no (i) at all
  });

  test("a pill gives back only what its head dropped", async ({ page }) => {
    await twoRangesCompare(page, 390);
    const flags = ((await page.locator("table.compare").getAttribute("data-fit")) ?? "").split(" ");
    await page.locator("table.compare thead button.badge").first().hover();
    const tip = page.locator(".result .tip");
    if (flags.includes("fq")) await expect(tip).toContainText(/\d+:\d\d [AP]M/); // pills only: the times
    else if (flags.includes("fd")) {
      await expect(tip).toContainText(/\d+ (h|min)/); // the length was dropped
      await expect(tip).not.toContainText(/\d+:\d\d [AP]M/); // the times are still in the head
    }
  });

  test("the panel's head stays on one line: the times go short, then Clear becomes an x", async ({ page }) => {
    const lineHeight = async (): Promise<number> => (await page.locator(".result .row1").boundingBox())!.height;
    await page.setViewportSize({ width: 1000, height: 900 });
    await open(page, "scenario=multi");
    const { eventStartMs } = await getMock(page);
    await dragBetween(page, eventStartMs - 14 * 60 * MIN, eventStartMs); // crosses midnight: the full times carry dates
    await expect(page.locator(".result .row1 .r-f")).toBeVisible();
    const oneLine = await lineHeight();
    await expect(page.getByRole("button", { name: "Clear" })).toHaveText("Clear", { useInnerText: true });

    for (const width of [600, 480, 400, 340]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(lineHeight, { message: `one line at ${width} px` }).toBeLessThanOrEqual(oneLine + 1);
    }
    // by now the times are short (their dates are a hover away) and nothing ran onto a second line
    await expect(page.locator(".result .row1 .r-s")).toBeVisible();
    await expect(page.locator(".result .row1 .r-s")).toHaveAttribute("title", /,/);
    await expect(page.locator(".result .row1")).not.toHaveClass(/h3/);
    await page.getByRole("button", { name: "Clear" }).click();
    await expect(page.locator(".result")).toHaveCount(0);
  });
});

test.describe("slide handle", () => {
  test("a wide band has a handle; dragging it moves the whole band and keeps its length", async ({ page }) => {
    const { all, first } = await zoomedAndMeasured(page);
    await expect(page.locator("ha-power-measure-chart .handle")).toBeVisible();
    const h = (await page.locator("ha-power-measure-chart .handle rect").boundingBox())!;
    const cx = h.x + h.width / 2;
    const cy = h.y + h.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 30, cy, { steps: 5 });
    await page.mouse.move(cx + 70, cy, { steps: 5 });
    await page.mouse.up();

    await expect.poll(async () => (await getSelection(page))!.startMs).not.toBe(first.startMs);
    const moved = (await getSelection(page))!;
    expect(moved.endMs - moved.startMs).toBe(first.endMs - first.startMs); // same length
    expect(moved.startMs).toBeGreaterThan(first.startMs); // slid right
    // the numbers follow the new window
    await expect
      .poll(async () => Math.abs((await energy(page)) - expectedKwh(all[GRID]!, moved.startMs, moved.endMs)))
      .toBeLessThan(0.011);
  });

  test("clicking the handle without dragging changes nothing", async ({ page }) => {
    const { first } = await zoomedAndMeasured(page);
    const h = (await page.locator("ha-power-measure-chart .handle rect").boundingBox())!;
    await page.mouse.click(h.x + h.width / 2, h.y + h.height / 2);
    await page.waitForTimeout(150);
    expect(await getSelection(page)).toEqual(first);
  });

  test("it cannot slide the band out of the visible chart", async ({ page }) => {
    const { first } = await zoomedAndMeasured(page);
    const view = await getView(page);
    const h = (await page.locator("ha-power-measure-chart .handle rect").boundingBox())!;
    const cx = h.x + h.width / 2;
    const cy = h.y + h.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 3000, cy, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await getSelection(page))!.startMs).toBe(view.startMs);
    const moved = (await getSelection(page))!;
    expect(moved.endMs - moved.startMs).toBe(first.endMs - first.startMs);
  });

  test("no handle on a band too narrow for it, nor in Zoom mode", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN); // a sliver of a 24 hour chart
    await expect(page.locator(".metric .value").first()).toBeVisible();
    await expect(page.locator("ha-power-measure-chart .handle")).toHaveCount(0);

    await page.getByRole("button", { name: "Zoom", exact: true }).click();
    await expect(page.locator("ha-power-measure-chart .handle")).toHaveCount(0);
  });
});

test.describe("(i) tooltips", () => {
  test("hover shows it inside the panel, leaving hides it, Escape closes a pinned one", async ({ page }) => {
    await zoomedAndMeasured(page);
    const info = page.locator(".result button.info").first();
    const tip = page.locator(".result .tip");
    await expect(tip).toHaveCount(0);
    await info.hover();
    await expect(tip).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(tip).toHaveCount(0);

    await info.click(); // pinned: stays after the pointer leaves
    await page.mouse.move(5, 5);
    await expect(tip).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tip).toHaveCount(0);
    await expect(page.locator(".result")).toBeVisible(); // Escape closed the tip first, not the result
  });

  test("on a phone the tooltip stays inside the panel and the screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, "scenario=multi&tou=1"); // a priced series has an (i): how its cost was worked out
    const { eventStartMs } = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    // on a card this narrow the names are dots, and a dot carries its row's notes
    await page.locator(".result button.dotbtn").nth(1).click();
    const tip = (await page.locator(".result .tip").boundingBox())!;
    const panel = (await page.locator(".result").boundingBox())!;
    expect(tip.x).toBeGreaterThanOrEqual(panel.x);
    expect(tip.x + tip.width).toBeLessThanOrEqual(panel.x + panel.width + 0.5);
    expect(tip.x).toBeGreaterThanOrEqual(0);
    expect(tip.x + tip.width).toBeLessThanOrEqual(360);
  });

  test("a gap shows as a caution (i), never as orange text", async ({ page }) => {
    await open(page, "scenario=gap");
    const { eventStartMs } = await getMock(page);
    await measureButton(page).click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    await expect(page.locator(".result button.info.caution")).toHaveCount(1);
    await expect(page.locator(".result ul, .result .warnings")).toHaveCount(0);
    await expect(page.locator(".metric .value").first()).toContainText("~"); // approximate marker
  });
});

test.describe("drawing", () => {
  test("a sensor that only reports on change is drawn flat, not as a slope between reports", async ({ page }) => {
    await open(page, "scenario=multi");
    const d = await page.locator("ha-power-measure-chart path.line[stroke='#10b981']").getAttribute("d");
    const points = [...d!.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    expect(points.length).toBeGreaterThan(20);
    // The inverter holds 615 W until a single step 99 minutes before the event, then 700 W.
    // Everything before the step must sit on ONE y value (the old straight-line drawing sloped toward the step).
    // Path coordinates are in the chart's own SVG space: plot left margin 54 px, then the plot width.
    const { eventStartMs } = await getMock(page);
    const { view, box } = await geometry(page);
    const stepX = 54 + ((eventStartMs - 99 * MIN - view.startMs) / (view.endMs - view.startMs)) * box.width;
    const before = points.filter((p) => p.x < stepX - 6);
    const after = points.filter((p) => p.x > stepX + 6);
    expect(before.length).toBeGreaterThan(10);
    expect(after.length).toBeGreaterThan(10);
    expect([...new Set(before.map((p) => p.y.toFixed(1)))]).toHaveLength(1);
    expect([...new Set(after.map((p) => p.y.toFixed(1)))]).toHaveLength(1);
    expect(after[0]!.y).toBeLessThan(before[0]!.y); // 700 W is higher on screen than 615 W
  });

  test("an outage shows as a faint dashed bridge across the hole; no bridge without one", async ({ page }) => {
    await open(page, "scenario=gap");
    await expect(page.locator("ha-power-measure-chart path.bridge")).toHaveCount(1);
    await page.goto("/?scenario=normal");
    await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
    await expect(page.locator("ha-power-measure-chart path.bridge")).toHaveCount(0);
  });
});

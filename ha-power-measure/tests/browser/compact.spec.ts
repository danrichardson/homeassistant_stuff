import { expect, test, type Page } from "@playwright/test";
import { expectedKwh, MIN, type MinuteSample } from "../../dev/synthetic";
import { addDrag, dragWith, zoomDrag } from "./gestures";

// Compact mode (`compact: true`): a plain graph until it is touched. The toolbar appears on hover, focus or tap.
// A selection opens the full result panel under the chart (the card grows, as the full card does). With
// `fixed_height: true` the result is one line where the time labels are, and the card never changes height.
// Local demo, SYNTHETIC data only.

const GRID = "sensor.synthetic_power_minute_average";
const SERIES = ["sensor.synthetic_solar_input", "sensor.synthetic_grid_to_ac500", "sensor.synthetic_inverter_output", GRID];
const NAMES = ["Solar Input", "Power Draw (Grid to AC500)", "Inverter Output", "Grid Use"];
/** 168 px of chart and 8 px of padding all round: three rows of the sections grid. */
const CARD_HEIGHT = 184;

interface Mock {
  all: Record<string, MinuteSample[]>;
  eventStartMs: number;
}

/** `fixed`: with `fixed_height: true` (the one-line result). Most tests here are about that form. */
async function open(page: Page, query = "scenario=multi", fixed = true): Promise<void> {
  await page.goto(`/?${query}&compact=1${fixed ? "&fixed=1" : ""}`);
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  await page.mouse.move(2, 2); // away from the card: nothing is hovered
}
const getMock = (page: Page): Promise<Mock> =>
  page.evaluate(() => {
    const m = (window as any).__mock;
    return { all: m.all, eventStartMs: m.eventStartMs };
  });
const getSelections = (page: Page): Promise<Array<{ startMs: number; endMs: number }>> =>
  page.evaluate(() => (window as any).__card._selections);
const cardHeight = (page: Page): Promise<number> =>
  page.evaluate(() => (window as any).__card.getBoundingClientRect().height);
const pageHeight = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollHeight);
const toolbarOpacity = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle((window as any).__card.shadowRoot.querySelector(".toolbar")).opacity);
const fitLevel = (page: Page): Promise<string | undefined> =>
  page.evaluate(() => ((window as any).__card.shadowRoot.querySelector(".strip .line") as HTMLElement | null)?.dataset.fit);
const number = (text: string): number => Number(text.replace(/[^0-9.\-]/g, ""));

test.describe("compact: a plain graph until it is touched", () => {
  test("no title row, no result, a hidden toolbar, and a fixed height", async ({ page }) => {
    await open(page);
    await expect(page.locator(".head")).toHaveCount(0);
    await expect(page.locator(".result")).toHaveCount(0);
    await expect(page.locator(".manual")).toHaveCount(0);
    expect(await toolbarOpacity(page)).toBe("0");
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
    // the title costs no height: it sits in the strip above the plot
    await expect(page.locator(".ctitle")).toHaveText("Energy Balance - AC & Solar");
    // the time axis is labelled while nothing is selected
    expect(await page.locator("ha-power-measure-chart text.tick.time").count()).toBeGreaterThan(2);
  });

  test("it asks the sections layout for the rows that hold it", async ({ page }) => {
    await open(page);
    const grid = await page.evaluate(() => (window as any).__card.getGridOptions());
    expect(grid).toEqual({ columns: "full", rows: 3, min_columns: 6, min_rows: 3 });
    expect(await page.evaluate(() => (window as any).__card.getCardSize())).toBe(4);
  });

  test("the height option sets the chart's height, and the rows follow", async ({ page }) => {
    await open(page, "scenario=multi&height=232");
    expect(await cardHeight(page)).toBe(248);
    const grid = await page.evaluate(() => (window as any).__card.getGridOptions());
    expect(grid.rows).toBe(4);
  });

  test("hovering the card shows the toolbar; leaving hides it again", async ({ page }) => {
    await open(page);
    const box = (await page.locator("ha-power-measure-card").boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => toolbarOpacity(page)).toBe("1");
    await page.mouse.move(2, 2);
    await expect.poll(() => toolbarOpacity(page)).toBe("0");
  });

  test("the toolbar is reachable by keyboard, and works from there", async ({ page }) => {
    await open(page);
    const focused = (): Promise<string | null> =>
      page.evaluate(() => (window as any).__card.shadowRoot.activeElement?.getAttribute("aria-label") ?? null);
    for (let i = 0; i < 30 && (await focused()) !== "Zoom"; i++) await page.keyboard.press("Tab");
    expect(await focused()).toBe("Zoom");
    await expect.poll(() => toolbarOpacity(page)).toBe("1"); // focus inside the card shows it
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Zoom", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Tab");
    expect(await focused()).toBe("Measure");
    await page.keyboard.press("Tab");
    expect(await focused()).toBe("Enter times");
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
  });

  test("the hidden toolbar does not swallow a drag that starts under it", async ({ page }) => {
    await open(page);
    const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
    const view = await page.evaluate(() => (window as any).__card._view);
    // start a few pixels inside the plot's top right corner, where the toolbar floats
    await page.mouse.move(2, 2);
    const y = box.y + 2;
    await page.mouse.move(box.x + box.width - 6, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 80, y, { steps: 6 });
    await page.mouse.up();
    const sels = await getSelections(page);
    expect(sels).toHaveLength(1);
    expect(sels[0]!.endMs).toBeLessThanOrEqual(view.endMs);
  });
});

test.describe("compact: a selection opens the full result (the default)", () => {
  test("the panel appears under the chart with every series, and clearing folds it away", async ({ page }) => {
    await open(page, "scenario=multi", false);
    const { all, eventStartMs } = await getMock(page);
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
    expect(await toolbarOpacity(page)).toBe("0");
    await expect(page.locator(".head")).toHaveCount(0);

    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    await expect(page.locator(".result.strip")).toHaveCount(0);
    expect(await cardHeight(page)).toBeGreaterThan(CARD_HEIGHT + 100); // it expands, like the full card
    // the time axis keeps its labels: nothing lies over it
    expect(await page.locator("ha-power-measure-chart text.tick.time").count()).toBeGreaterThan(2);
    // the same figures as the full card, checked against an independent calculation
    const sel = (await getSelections(page))[0]!;
    for (const [i, id] of SERIES.entries()) {
      const cell = page.locator("table.multi tbody tr", { hasText: NAMES[i]! }).locator("td").nth(1);
      expect(Math.abs(number(await cell.innerText()) - expectedKwh(all[id]!, sel.startMs, sel.endMs))).toBeLessThan(0.011);
    }
    // two ranges: Add up / Compare, as on the full card
    await addDrag(page, eventStartMs - 300 * MIN, eventStartMs - 200 * MIN);
    await expect(page.getByRole("button", { name: "Compare" })).toBeVisible();

    await page.getByRole("button", { name: "Clear" }).click();
    await expect(page.locator(".result")).toHaveCount(0);
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
  });

  test("it leaves its height to the layout, since it grows", async ({ page }) => {
    await open(page, "scenario=multi", false);
    const grid = await page.evaluate(() => (window as any).__card.getGridOptions());
    expect(grid).toEqual({ columns: "full", rows: "auto", min_columns: 6 });
  });

  test("on a phone the panel fits the card without overflowing the page", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await open(page, "scenario=multi", false);
    const { eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator("table.multi")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const panel = (await page.locator(".result").boundingBox())!;
    const card = (await page.locator("ha-power-measure-card").boundingBox())!;
    expect(panel.x).toBeGreaterThanOrEqual(card.x);
    expect(panel.x + panel.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
  });
});

test.describe("compact, fixed height: measuring never moves the page", () => {
  test("the card and the page keep their height through select, add, zoom and typed times", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const before = { card: await cardHeight(page), page: await pageHeight(page) };
    const same = async (): Promise<void> => {
      expect(await cardHeight(page)).toBe(before.card);
      expect(await pageHeight(page)).toBe(before.page);
    };

    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".result.strip")).toBeVisible();
    await expect(page.locator(".strip button.chip")).toHaveCount(4);
    await same();
    // the result took the place of the time labels
    await expect(page.locator("ha-power-measure-chart text.tick.time")).toHaveCount(0);
    expect(await toolbarOpacity(page)).toBe("1"); // in use: the toolbar stays up

    await addDrag(page, eventStartMs - 300 * MIN, eventStartMs - 200 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(2);
    await same();

    await zoomDrag(page, eventStartMs - 400 * MIN, eventStartMs + 200 * MIN);
    await expect(page.getByRole("button", { name: "Zoom out" })).toBeVisible();
    await same();

    await page.getByRole("button", { name: "Enter times" }).click();
    await expect(page.locator(".manual")).toBeVisible();
    await same();
    // the times panel lies over the chart, inside the card
    const panel = (await page.locator(".manual").boundingBox())!;
    const card = (await page.locator("ha-power-measure-card").boundingBox())!;
    expect(panel.y).toBeGreaterThanOrEqual(card.y);
    expect(panel.y + panel.height).toBeLessThanOrEqual(card.y + card.height + 0.5);
    await page.getByRole("button", { name: "Enter times" }).click();

    await page.getByRole("button", { name: "Clear", exact: true }).click();
    await expect(page.locator(".result")).toHaveCount(0);
    expect(await page.locator("ha-power-measure-chart text.tick.time").count()).toBeGreaterThan(2);
    await same();
  });

  test("loading keeps the same height as the loaded chart", async ({ page }) => {
    await page.goto("/?scenario=multi&compact=1&latency=1500");
    await expect(page.getByText("Loading history...")).toBeVisible();
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
    await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
  });

  test("no history: the message lies over the chart, the height holds", async ({ page }) => {
    await page.goto("/?scenario=nodata&compact=1");
    await expect(page.getByText("No history in this period.")).toBeVisible();
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
  });
});

test.describe("compact, fixed height: the one-line result", () => {
  test("each series' figure matches an independent calculation; its tooltip adds only what the line lacks", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await open(page);
    const { all, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    const chips = page.locator(".strip button.chip");
    await expect(chips).toHaveCount(4);
    const sel = (await getSelections(page))[0]!;
    for (const [i, id] of SERIES.entries()) {
      const shown = number(await chips.nth(i).locator(".v .n").innerText());
      expect(Math.abs(shown - expectedKwh(all[id]!, sel.startMs, sel.endMs))).toBeLessThan(0.011);
      await chips.nth(i).hover();
      const tip = page.locator(".result .tip");
      await expect(tip).toContainText("Average power");
      await expect(tip).not.toContainText(NAMES[i]!); // the name is on the line
      await expect(tip).not.toContainText("kWh"); // and so is the energy
    }
    // with the times on the line there is nothing for an (i) to say
    await expect(page.locator(".strip button.info")).toBeHidden();
    // the tooltip opens over the chart, never below the card
    const tip = (await page.locator(".result .tip").boundingBox())!;
    const card = (await page.locator("ha-power-measure-card").boundingBox())!;
    expect(tip.y + tip.height).toBeLessThanOrEqual(card.y + card.height);
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
  });

  test("one series: energy, length, average and cost on the line", async ({ page }) => {
    await open(page, "rate=0.15");
    const { all, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    const line = page.locator(".strip .line");
    await expect(line.locator(".m.main")).toBeVisible();
    const sel = (await getSelections(page))[0]!;
    const kwh = expectedKwh(all[GRID]!, sel.startMs, sel.endMs);
    expect(Math.abs(number(await line.locator(".m.main").innerText()) - kwh)).toBeLessThan(0.011);
    await expect(line).toContainText("55 min");
    await expect(line).toContainText("avg");
    await expect(line).toContainText(`$${(kwh * 0.15).toFixed(2)}`);
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
    // the (i) carries the rest, and nothing that is already on the line
    await line.locator("button.info").hover();
    await expect(page.locator(".result .tip")).toContainText("Peak");
    await expect(page.locator(".result .tip")).not.toContainText("Source:");
  });

  test("several ranges are added up per series, and Escape clears", async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await open(page);
    const { all, eventStartMs } = await getMock(page);
    await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
    await addDrag(page, eventStartMs - 300 * MIN, eventStartMs - 200 * MIN);
    await expect.poll(async () => (await getSelections(page)).length).toBe(2);
    const sels = await getSelections(page);
    await expect(page.locator(".strip .when")).toContainText("2 ranges");
    const want = sels.reduce((t, r) => t + expectedKwh(all[GRID]!, r.startMs, r.endMs), 0);
    await expect
      .poll(async () => Math.abs(number(await page.locator(".strip button.chip").nth(3).locator(".v .n").innerText()) - want))
      .toBeLessThan(0.011);
    await page.locator(".strip button.chip").first().focus();
    await page.keyboard.press("Escape"); // closes the tooltip
    await page.keyboard.press("Escape"); // clears the selection
    await expect(page.locator(".result")).toHaveCount(0);
    expect(await getSelections(page)).toHaveLength(0);
  });

  test("it gives up the cheapest things first as the card narrows, and never scrolls four series on a phone", async ({ page }) => {
    const levels: number[] = [];
    for (const width of [1400, 1000, 760, 560, 360]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page);
      const { eventStartMs } = await getMock(page);
      await dragWith(page, eventStartMs, eventStartMs + 55 * MIN);
      await expect(page.locator(".strip button.chip")).toHaveCount(4);
      await expect.poll(() => fitLevel(page)).toBeDefined();
      levels.push(Number(await fitLevel(page)));
      const fit = await page.evaluate(() => {
        const line = (window as any).__card.shadowRoot.querySelector(".strip .line") as HTMLElement;
        const info = line.querySelector("button.info")!.getBoundingClientRect();
        const actions = line.querySelector(".actions")!.getBoundingClientRect();
        const names = [...line.querySelectorAll<HTMLElement>(".chip .nm")].filter((n) => n.offsetParent !== null);
        return {
          short: line.scrollWidth - line.clientWidth,
          spare: actions.left - info.right, // empty room between the figures and the buttons
          names: names.length,
          narrowest: Math.min(...names.map((n) => n.getBoundingClientRect().width)),
        };
      });
      expect(fit.short, `the line fits at ${width} px`).toBeLessThanOrEqual(1);
      // names are only given up when there is no room for them: no dots beside a wide empty gap
      if (fit.names === 0) expect(fit.spare, `dots at ${width} px only when names cannot fit`).toBeLessThan(4 * 46 + 4 * 5);
      else expect(fit.narrowest).toBeGreaterThanOrEqual(40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      expect(await cardHeight(page)).toBe(CARD_HEIGHT);
    }
    // on the phone the names are dots: now a figure's tooltip names it, and the (i) has the times the line dropped
    await page.locator(".strip button.chip").nth(1).hover();
    await expect(page.locator(".result .tip")).toContainText(NAMES[1]!);
    await page.locator(".strip button.info").hover();
    await expect(page.locator(".result .tip")).toContainText(/\d+:\d\d [AP]M/);
    expect(levels[0]).toBe(0); // room for everything: times, length, names, figures
    expect(levels).toEqual([...levels].sort((a, b) => a - b)); // narrower never shows more
    expect(levels[2]).toBe(1); // 760 px: the times go, the names stay (cut to the room left)
    expect(levels[4]).toBeGreaterThanOrEqual(2); // a phone: dots, not names
    // names whole on the widest card
    await page.setViewportSize({ width: 1400, height: 800 });
    await expect.poll(() => fitLevel(page)).toBe("0");
    await expect(page.locator(".strip button.chip .nm").nth(1)).toHaveText(NAMES[1]!);
    await expect(page.locator(".strip .when .range")).toBeVisible();
  });
});

test.describe("compact: touch", () => {
  test.use({ hasTouch: true });

  test("a tap on the card shows the toolbar; a tap elsewhere puts it away", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto("/?scenario=multi&compact=1");
    await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
    expect(await toolbarOpacity(page)).toBe("0");
    const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => toolbarOpacity(page)).toBe("1");
    expect(await cardHeight(page)).toBe(CARD_HEIGHT);
    await expect(page.getByRole("button", { name: "Measure", exact: true })).toBeVisible();
    await page.touchscreen.tap(20, 20);
    await expect.poll(() => toolbarOpacity(page)).toBe("0");
  });
});

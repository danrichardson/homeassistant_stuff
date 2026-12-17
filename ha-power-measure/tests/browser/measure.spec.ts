import { expect, test, type Page } from "@playwright/test";
import { expectedKwh, MIN, type MinuteSample } from "../../dev/synthetic";
import { zoomDrag } from "./gestures";
import { VERSION } from "../../src/version";

// End-to-end tests against the local demo (a simulated HA with SYNTHETIC data).
// They verify the card's behaviour in a real browser. They do NOT verify a live
// Home Assistant instance.

interface Mock {
  samples: MinuteSample[];
  full: Record<string, MinuteSample[]>;
  eventStartMs: number;
}

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/?${query}`);
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
}

const getMock = (page: Page): Promise<Mock> =>
  page.evaluate(() => {
    const m = (window as unknown as { __mock: Mock }).__mock;
    return { samples: m.samples, full: m.full, eventStartMs: m.eventStartMs };
  });

const getView = (page: Page): Promise<{ startMs: number; endMs: number }> =>
  page.evaluate(() => (window as any).__card._view);

const getSelection = (page: Page): Promise<{ startMs: number; endMs: number } | null> =>
  page.evaluate(() => (window as any).__card._selections[0] ?? null);

async function overlayCentre(page: Page): Promise<{ x: number; y: number }> {
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Drag across the plot between two instants, using the real mouse. */
async function dragBetween(page: Page, fromMs: number, toMs: number): Promise<void> {
  const view = await getView(page);
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  const y = box.y + box.height / 2;
  await page.mouse.move(x(fromMs), y);
  await page.mouse.down();
  await page.mouse.move((x(fromMs) + x(toMs)) / 2, y, { steps: 6 });
  await page.mouse.move(x(toMs), y, { steps: 6 });
  await page.mouse.up();
}

const modeButton = (page: Page, name: RegExp) => page.getByRole("button", { name });
/** Hover the n-th (i) icon in the result panel and return the tooltip text. */
async function infoText(page: Page, index = 0): Promise<string> {
  await page.locator(".result button.info").nth(index).hover();
  const tip = page.locator(".result .tip");
  await expect(tip).toBeVisible();
  return tip.innerText();
}
const noResultPanel = (page: Page) => expect(page.locator(".result")).toHaveCount(0);
const energyText = async (page: Page): Promise<number> => {
  const text = await page.locator(".metric .value").first().innerText();
  return Number(text.replace(/[^0-9.\-]/g, ""));
};

test.describe("Measure is the default; the right button zooms", () => {
  test("starts in Measure; a left drag measures and a right drag zooms", async ({ page }) => {
    await open(page);
    await expect(modeButton(page, /^Measure$/)).toHaveAttribute("aria-pressed", "true");
    await expect(modeButton(page, /^Zoom$/)).toHaveAttribute("aria-pressed", "false");

    const { eventStartMs } = await getMock(page);
    const before = await getView(page);
    await zoomDrag(page, eventStartMs - 30 * MIN, eventStartMs + 90 * MIN);

    const after = await getView(page);
    expect(after.endMs - after.startMs).toBeLessThan((before.endMs - before.startMs) / 4);
    await expect(page.getByRole("button", { name: "Zoom out" })).toBeVisible();
    await noResultPanel(page); // zooming selects nothing: no result box at all
    expect(await getSelection(page)).toBeNull();

    await page.getByRole("button", { name: "Zoom out" }).click();
    expect(await getView(page)).toEqual(before);

    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN); // a plain left drag measures
    await expect(page.locator(".metric .value").first()).toBeVisible();
    expect(await getView(page)).toEqual(before);
  });

  test("the context menu is suppressed over the plot so a right drag can zoom", async ({ page }) => {
    await open(page);
    const prevented = await page.evaluate(() => {
      const overlay = document
        .querySelector("ha-power-measure-card")!
        .shadowRoot!.querySelector("ha-power-measure-chart")!
        .shadowRoot!.querySelector(".overlay")!;
      const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      overlay.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(prevented).toBe(true);
  });

  test("in Zoom mode the buttons swap: left zooms, right measures", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /^Zoom$/).click();
    const before = await getView(page);
    await dragBetween(page, eventStartMs - 30 * MIN, eventStartMs + 90 * MIN);
    expect((await getView(page)).endMs - (await getView(page)).startMs).toBeLessThan(before.endMs - before.startMs);
    await noResultPanel(page);

    const view = await getView(page);
    const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
    const px = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
    await page.mouse.move(px(eventStartMs), box.y + box.height / 2);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(px(eventStartMs + 20 * MIN), box.y + box.height / 2, { steps: 6 });
    await page.mouse.up({ button: "right" });
    await expect(page.locator(".metric .value").first()).toBeVisible(); // measured
  });
});

test.describe("Measure mode", () => {
  test("drag over the event gives kWh matching an independent calculation", async ({ page }) => {
    await open(page);
    const { samples, eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);

    await expect(page.locator(".metric .value").first()).toBeVisible();
    const sel = (await getSelection(page))!;
    const truth = expectedKwh(samples, sel.startMs, sel.endMs);
    const shown = await energyText(page);
    expect(truth).toBeGreaterThan(1.7); // plausible: ~2 kWh, like the reference screenshot
    expect(truth).toBeLessThan(2.3);
    expect(Math.abs(shown - truth)).toBeLessThan(0.011); // display rounds to 0.01
    await expect(page.getByText(/55 min|54 min|56 min/).first()).toBeVisible();
    // the (i) adds only what the tiles do not show: no source line for plain recorder history, no boilerplate
    const tip = await infoText(page);
    expect(tip).toContain("Peak");
    expect(tip).not.toContain("Source:");
    expect(tip).not.toContain("utility meter");
    await expect(page.locator(".result button.info")).not.toHaveClass(/caution/); // clean result: neutral (i)
    await expect(page.locator(".result .warnings, .result .quality")).toHaveCount(0); // no orange text
  });

  test("zooming never moves the controls, and the live value is rounded", async ({ page }) => {
    await open(page);
    await expect(page.locator(".now")).toHaveText("85.1 W"); // mock state is 85.123456789
    const toolbar = page.locator(".toolbar");
    const before = (await toolbar.boundingBox())!;
    const head = (await page.locator(".head").boundingBox())!;
    const fixed = ["Zoom", "Measure", "Enter times"];
    const boxes = async () => Promise.all(fixed.map(async (n) => (await page.getByRole("button", { name: n, exact: true }).boundingBox())!));
    const buttonsBefore = await boxes();
    const { eventStartMs } = await getMock(page);
    await zoomDrag(page, eventStartMs - 30 * MIN, eventStartMs + 90 * MIN);
    const reset = page.getByRole("button", { name: "Zoom out" });
    await expect(reset).toBeVisible(); // it appears to the LEFT of the fixed buttons...
    expect(await boxes()).toEqual(buttonsBefore); // ...which do not move at all
    expect((await page.locator(".head").boundingBox())!.height).toBe(head.height);
    await expect(page.getByRole("button", { name: "Refresh history" })).toHaveCount(0); // no separate refresh button
    await reset.click();
    await expect(reset).toHaveCount(0);
    expect(await toolbar.boundingBox()).toEqual(before);
    expect(await boxes()).toEqual(buttonsBefore);
  });

  test("double-clicking the chart also resets the zoom", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const full = await getView(page);
    await zoomDrag(page, eventStartMs - 30 * MIN, eventStartMs + 90 * MIN);
    expect((await getView(page)).endMs - (await getView(page)).startMs).toBeLessThan(full.endMs - full.startMs);
    const { x, y } = await overlayCentre(page);
    await page.mouse.dblclick(x, y);
    expect(await getView(page)).toEqual(full);
  });

  test("a measure drag does not change the zoom", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const before = await getView(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    expect(await getView(page)).toEqual(before);
  });

  test("right-to-left drag selects the same range as left-to-right", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const forward = await getSelection(page);
    const kwhForward = await energyText(page);

    await page.getByRole("button", { name: "Clear" }).click();
    expect(await getSelection(page)).toBeNull();

    await dragBetween(page, eventStartMs + 55 * MIN, eventStartMs);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    expect(await getSelection(page)).toEqual(forward);
    expect(await energyText(page)).toBe(kwhForward);
  });

  test("a click or tiny drag measures nothing", async ({ page }) => {
    await open(page);
    await modeButton(page, /Measure/).first().click();
    const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await noResultPanel(page);
  });

  test("Escape clears the selection and result", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const measure = modeButton(page, /Measure/).first();
    await measure.click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    await measure.focus();
    await page.keyboard.press("Escape");
    await noResultPanel(page);
    expect(await getSelection(page)).toBeNull();
  });

  test("switching back to Zoom keeps the result; Zoom drags work again", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    await modeButton(page, /^Zoom$/).click();
    await expect(page.locator(".metric .value").first()).toBeVisible(); // result preserved
    await dragBetween(page, eventStartMs - 20 * MIN, eventStartMs + 70 * MIN);
    await expect(page.getByRole("button", { name: "Zoom out" })).toBeVisible();
  });

  test("measuring inside a zoomed view uses real times, not pixels", async ({ page }) => {
    await open(page);
    const { samples, eventStartMs } = await getMock(page);
    await zoomDrag(page, eventStartMs - 60 * MIN, eventStartMs + 120 * MIN); // zoom in
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs + 10 * MIN, eventStartMs + 40 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const sel = (await getSelection(page))!;
    expect(sel.startMs).toBeGreaterThan(eventStartMs);
    expect(Math.abs(await energyText(page) - expectedKwh(samples, sel.startMs, sel.endMs))).toBeLessThan(0.011);
  });

  test("cost is shown only with a valid configured rate", async ({ page }) => {
    await open(page, "rate=0.15");
    const { samples, eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    const sel = (await getSelection(page))!;
    await expect(page.getByText(/Estimated cost at \$0\.15\/kWh/)).toBeVisible();
    const costText = await page.locator(".metric", { hasText: "Estimated cost" }).locator(".value").innerText();
    const cost = Number(costText.replace(/[^0-9.]/g, ""));
    expect(Math.abs(cost - expectedKwh(samples, sel.startMs, sel.endMs) * 0.15)).toBeLessThan(0.01);
  });

  test("no rate configured: no cost at all", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    await expect(page.getByText(/Estimated cost/)).toHaveCount(0);
  });

  test("an invalid rate shows a reason instead of a cost", async ({ page }) => {
    await open(page, "rate=-1");
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.getByText(/Cost not shown: cost_per_kwh must not be negative/)).toBeVisible();
    await expect(page.getByText(/Estimated cost at/)).toHaveCount(0);
  });
});

test.describe("data scenarios", () => {
  test("gap in the data: bridged by interpolation, shown in the (i), flagged as rough", async ({ page }) => {
    await open(page, "scenario=gap");
    const { full, eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const sel = (await getSelection(page))!;
    // The 15 minute outage sits inside a plateau, so interpolating across it lands near the truth.
    const truth = expectedKwh(full["sensor.synthetic_power_minute_average"]!, sel.startMs, sel.endMs);
    expect(Math.abs((await energyText(page)) - truth)).toBeLessThan(0.05);
    // ...but 15 of 55 minutes is more than the 20% limit, so it says so (caution icon, no orange text)
    await expect(page.locator(".result button.info")).toHaveClass(/caution/);
    const tip = await infoText(page);
    expect(tip).toMatch(/Filled 1 gap \(15 min\)/);
    expect(tip).toMatch(/rough estimate/);
    await expect(page.getByText(/Incomplete history/)).toHaveCount(0); // not a "partial" result any more
  });

  test("a gap inside the 20% limit is bridged quietly: neutral (i), no rough-estimate warning", async ({ page }) => {
    await open(page, "scenario=gap");
    const { full, eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs - 30 * MIN, eventStartMs + 120 * MIN); // 15 of 150 minutes
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const sel = (await getSelection(page))!;
    expect(Math.abs((await energyText(page)) - expectedKwh(full["sensor.synthetic_power_minute_average"]!, sel.startMs, sel.endMs))).toBeLessThan(0.05);
    await expect(page.locator(".result button.info")).not.toHaveClass(/caution/);
    const tip = await infoText(page);
    expect(tip).toMatch(/Filled 1 gap/);
    expect(tip).not.toMatch(/rough estimate/);
  });

  test("raw history gone: falls back to 5-minute statistics and says so", async ({ page }) => {
    await open(page, "scenario=statsonly");
    const { samples, eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    expect(await infoText(page)).toContain("Source: 5-minute statistics (estimated).");
    const sel = (await getSelection(page))!;
    const shown = await energyText(page);
    // Bin edges are approximated, so allow a looser tolerance than raw history.
    expect(Math.abs(shown - expectedKwh(samples, sel.startMs, sel.endMs))).toBeLessThan(0.12);
  });

  test("no data anywhere: says so, never shows 0 kWh", async ({ page }) => {
    await page.goto("/?scenario=nodata");
    await expect(page.getByText("No history in this period.")).toBeVisible();
  });

  test("a kW sensor converts correctly (same energy as the W sensor)", async ({ page }) => {
    await open(page, "scenario=kw");
    const { samples, eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const sel = (await getSelection(page))!;
    expect(Math.abs(await energyText(page) - expectedKwh(samples, sel.startMs, sel.endMs))).toBeLessThan(0.011);
  });

  test("an entity whose state is not a number gets a friendly message", async ({ page }) => {
    await page.goto("/?scenario=badunit");
    await expect(page.getByRole("alert")).toContainText("is not a numeric sensor");
  });
});

test.describe("accessible fallback and lifecycle", () => {
  test("times can be typed instead of dragged", async ({ page }) => {
    await open(page);
    const { samples, eventStartMs } = await getMock(page);
    await expect(page.locator(".manual")).toHaveCount(0); // hidden until asked for
    await page.getByRole("button", { name: "Enter times" }).click();
    await expect(page.getByRole("button", { name: "Enter times" })).toHaveAttribute("aria-pressed", "true");
    const local = (ms: number): Promise<string> =>
      page.evaluate((t) => {
        const d = new Date(t);
        const p = (n: number): string => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
      }, ms);
    await page.getByLabel("Start").fill(await local(eventStartMs));
    await page.getByLabel("End").fill(await local(eventStartMs + 55 * MIN));
    // no button to press: the times apply as soon as both are filled in
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const sel = (await getSelection(page))!;
    expect(sel.endMs - sel.startMs).toBe(55 * MIN);
    expect(Math.abs(await energyText(page) - expectedKwh(samples, sel.startMs, sel.endMs))).toBeLessThan(0.011);
  });

  test("identical start and end is rejected with a message", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Enter times" }).click();
    await page.getByLabel("Start").fill("2026-11-19T03:00:00");
    await page.getByLabel("End").fill("2026-11-19T03:00:00");
    await expect(page.getByText("Start and end must be different times.")).toBeVisible();
  });

  test("removing and re-adding the card leaves no errors and still works", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page);
    await page.evaluate(() => {
      const card = (window as any).__card as HTMLElement;
      card.remove();
      document.getElementById("mount")!.appendChild(card);
    });
    await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("history is fetched once, not on every interaction", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    const callsBefore = await page.evaluate(() => (window as any).__mock.callLog.length);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await dragBetween(page, eventStartMs + 5 * MIN, eventStartMs + 30 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const callsAfter = await page.evaluate(() => (window as any).__mock.callLog.length);
    expect(callsAfter).toBe(callsBefore); // selections inside the loaded window reuse cached history
    expect(callsBefore).toBe(1);
  });
});

test.describe("layout and themes", () => {
  test("asks the sections layout for full width and shows its version in debug", async ({ page }) => {
    await open(page, "debug=1");
    const grid = await page.evaluate(() => (window as any).__card.getGridOptions());
    expect(grid).toEqual({ columns: "full", rows: "auto", min_columns: 6 });
    await expect(page.locator("pre.debug")).toContainText(`"version": "${VERSION}"`);
  });

  test("phone width: nothing overflows horizontally", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await open(page, "rate=0.15");
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("selection survives a window resize (stored as time, not pixels)", async ({ page }) => {
    await open(page);
    const { eventStartMs } = await getMock(page);
    await modeButton(page, /Measure/).first().click();
    await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
    await expect(page.locator(".metric .value").first()).toBeVisible();
    const before = await getSelection(page);
    await page.setViewportSize({ width: 700, height: 800 });
    await expect(page.locator(".band.measure").first()).toBeVisible();
    expect(await getSelection(page)).toEqual(before);
    // the band is still aligned with the same instants after the resize
    const view = await getView(page);
    const overlay = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
    const band = (await page.locator(".band.measure").first().boundingBox())!;
    const expectedX = overlay.x + ((before!.startMs - view.startMs) / (view.endMs - view.startMs)) * overlay.width;
    expect(Math.abs(band.x - expectedX)).toBeLessThan(1.5);
  });

  for (const theme of ["dark", "light"] as const) {
    test(`${theme} theme renders and keeps readable contrast on result text`, async ({ page }) => {
      await open(page, `theme=${theme}&rate=0.15`);
      const { eventStartMs } = await getMock(page);
      await modeButton(page, /Measure/).first().click();
      await dragBetween(page, eventStartMs, eventStartMs + 55 * MIN);
      await expect(page.locator(".metric .value").first()).toBeVisible();
      const [fg, bg] = await page.evaluate(() => {
        const el = document.querySelector("ha-power-measure-card")!.shadowRoot!.querySelector(".metric .value")!;
        const card = document.querySelector("ha-power-measure-card")!.shadowRoot!.querySelector("ha-card")!;
        return [getComputedStyle(el).color, getComputedStyle(card).backgroundColor];
      });
      const lum = (rgb: string): number => {
        const [r, g, b] = (rgb.match(/[\d.]+/g) ?? ["0", "0", "0"]).slice(0, 3).map((v) => {
          const c = Number(v) / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const [hi, lo] = [Math.max(lum(fg!), lum(bg!)), Math.min(lum(fg!), lum(bg!))];
      expect((hi + 0.05) / (lo + 0.05)).toBeGreaterThan(4.5);
    });
  }
});

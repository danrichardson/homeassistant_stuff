import { expect, test, type Page } from "@playwright/test";
import { MIN } from "../../dev/synthetic";

// Generates docs/screenshots/*.png from the local demo (SYNTHETIC data).
// Opt-in so normal runs do not rewrite files:  SCREENSHOTS=1 npm run test:e2e -- screenshots
test.skip(!process.env.SCREENSHOTS, "set SCREENSHOTS=1 to regenerate docs/screenshots");

async function measure(page: Page, startOffsetMin: number, endOffsetMin: number): Promise<void> {
  const { eventStartMs } = await page.evaluate(() => ({ eventStartMs: (window as any).__mock.eventStartMs as number }));
  const view = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
  await page.getByRole("button", { name: /Measure/ }).first().click();
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  const y = box.y + box.height / 2;
  await page.mouse.move(x(eventStartMs + startOffsetMin * MIN), y);
  await page.mouse.down();
  await page.mouse.move(x(eventStartMs + endOffsetMin * MIN), y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".metric .value, table.multi").first()).toBeVisible();
  await page.mouse.move(0, 0);
}

const shot = (page: Page, name: string) =>
  page.locator("ha-power-measure-card").screenshot({ path: `docs/screenshots/${name}.png` });

test("desktop dark, measured with cost", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/?rate=0.15");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  await measure(page, 0, 55);
  await shot(page, "01-measure-dark");
});

test("desktop light, zoomed then measured", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/?theme=light&rate=0.15");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  const { eventStartMs } = await page.evaluate(() => ({ eventStartMs: (window as any).__mock.eventStartMs as number }));
  const view = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  await page.mouse.move(x(eventStartMs - 60 * MIN), box.y + 100);
  await page.mouse.down();
  await page.mouse.move(x(eventStartMs + 120 * MIN), box.y + 100, { steps: 8 });
  await page.mouse.up();
  await measure(page, 0, 55);
  await shot(page, "02-zoomed-measure-light");
});

test("phone", async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 900 });
  await page.goto("/?rate=0.15");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  await measure(page, 0, 55);
  await shot(page, "03-phone-dark");
});

test("gap in data: partial coverage", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto("/?scenario=gap&rate=0.15");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  await measure(page, 0, 55);
  await shot(page, "04-partial-coverage");
});

test("multi series: measured, then tooltip", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 900 });
  await page.goto("/?scenario=multi&rate=0.15&avg=5&stroke=1.5");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  await measure(page, 0, 55);
  await expect(page.locator("table.multi")).toBeVisible();
  await shot(page, "05-multi-series-measured");
  const { eventStartMs } = await page.evaluate(() => ({ eventStartMs: (window as any).__mock.eventStartMs as number }));
  const view = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = box.x + (((eventStartMs - 90 * MIN) - view.startMs) / (view.endMs - view.startMs)) * box.width;
  await page.mouse.move(x, box.y + box.height / 2);
  await expect(page.locator("ha-power-measure-chart .tip")).toBeVisible();
  await shot(page, "06-multi-series-tooltip");
});

test("compact: the result opens under the graph", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 600 });
  await page.goto("/?scenario=multi&compact=1&avg=5&stroke=1.5");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  await page.locator("ha-power-measure-chart .overlay").hover(); // bring the toolbar up so Measure can be clicked
  await measure(page, -20, 75);
  await expect(page.locator("table.multi")).toBeVisible();
  await shot(page, "12-compact-expanded");
});

test("compact with a fixed height: a plain graph, then measured on one line", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 500 });
  await page.goto("/?scenario=multi&compact=1&fixed=1&avg=5&stroke=1.5");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  await page.mouse.move(0, 0);
  await shot(page, "08-compact-idle");
  const { eventStartMs } = await page.evaluate(() => ({ eventStartMs: (window as any).__mock.eventStartMs as number }));
  const view = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  await page.mouse.move(x(eventStartMs - 20 * MIN), box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x(eventStartMs + 75 * MIN), box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".strip button.chip")).toHaveCount(4);
  await page.mouse.move(0, 0);
  await shot(page, "09-compact-measured");
  await page.locator(".strip button.chip").nth(3).hover();
  await expect(page.locator(".result .tip")).toBeVisible();
  await shot(page, "10-compact-tooltip");
});

test("compact with a fixed height on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 500 });
  await page.goto("/?scenario=multi&compact=1&fixed=1&avg=5&stroke=1.5");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  const { eventStartMs } = await page.evaluate(() => ({ eventStartMs: (window as any).__mock.eventStartMs as number }));
  const view = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  await page.mouse.move(x(eventStartMs - 60 * MIN), box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x(eventStartMs + 120 * MIN), box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".strip button.chip")).toHaveCount(4);
  await page.mouse.move(0, 0);
  await shot(page, "11-compact-phone");
});

test("zoomed, measured, handle and (i) tooltip", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 700 });
  await page.goto("/?scenario=gap&rate=0.15");
  await expect(page.locator("ha-power-measure-chart .overlay")).toBeVisible();
  const { eventStartMs } = await page.evaluate(() => ({ eventStartMs: (window as any).__mock.eventStartMs as number }));
  const view = await page.evaluate(() => (window as any).__card._view as { startMs: number; endMs: number });
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  await page.mouse.move(x(eventStartMs - 40 * MIN), box.y + 100);
  await page.mouse.down();
  await page.mouse.move(x(eventStartMs + 100 * MIN), box.y + 100, { steps: 8 });
  await page.mouse.up();
  await measure(page, 0, 55);
  await page.locator(".result button.info").first().hover();
  await expect(page.locator(".result .tip")).toBeVisible();
  await shot(page, "07-handle-and-info");
});

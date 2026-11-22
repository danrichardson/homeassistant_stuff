import type { Page } from "@playwright/test";

// Shared mouse helpers for the browser specs. The card now opens in Measure mode:
// a left drag measures, a right drag zooms, a middle drag pans, Ctrl/Shift + drag adds a range.

export interface Range {
  startMs: number;
  endMs: number;
}

export const getViewOf = (page: Page): Promise<Range> => page.evaluate(() => (window as any).__card._view);
export const getSelections = (page: Page): Promise<Range[]> => page.evaluate(() => (window as any).__card._selections);

export async function plotGeometry(page: Page) {
  const view = await getViewOf(page);
  const box = (await page.locator("ha-power-measure-chart .overlay").boundingBox())!;
  const x = (t: number): number => box.x + ((t - view.startMs) / (view.endMs - view.startMs)) * box.width;
  return { view, box, x, y: box.y + box.height / 2 };
}

type Button = "left" | "right" | "middle";

/** Drag across the plot between two instants with the given mouse button (and modifier keys held). */
export async function dragWith(
  page: Page,
  fromMs: number,
  toMs: number,
  button: Button = "left",
  modifiers: Array<"Control" | "Shift" | "Meta"> = [],
): Promise<void> {
  const { x, y } = await plotGeometry(page);
  for (const m of modifiers) await page.keyboard.down(m);
  await page.mouse.move(x(fromMs), y);
  await page.mouse.down({ button });
  await page.mouse.move((x(fromMs) + x(toMs)) / 2, y, { steps: 6 });
  await page.mouse.move(x(toMs), y, { steps: 6 });
  await page.mouse.up({ button });
  for (const m of modifiers.slice().reverse()) await page.keyboard.up(m);
}

/** A zoom drag: the right button, which zooms while the card is in Measure mode. */
export const zoomDrag = (page: Page, fromMs: number, toMs: number): Promise<void> => dragWith(page, fromMs, toMs, "right");

/** A measure drag that ADDS a range (Ctrl held). */
export const addDrag = (page: Page, fromMs: number, toMs: number): Promise<void> =>
  dragWith(page, fromMs, toMs, "left", ["Control"]);

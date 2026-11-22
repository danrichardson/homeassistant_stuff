// Dev tool: how does the result table fit the card at different widths?
//
//   npm run dev                      (in one terminal; the demo on http://localhost:5199)
//   node scripts/fit-sweep.mjs       (in another; prints one line per width)
//   node scripts/fit-sweep.mjs --shots   also saves a screenshot per width into ./test-results/fit-sweep/
//
// For 2 ranges (Add up and Compare) and 3 ranges (Compare) it prints which moves the card gave up to fit (the
// `data-fit` flags, see `_fitTable` in src/card/power-measure-card.ts and decision D14), how many pixels the table
// still overflows its frame by (<= 0 means it fits, > 0 means it scrolls), the longest name's state, and how long the
// decision took. Use it after changing the fit costs, the minimum name widths or the table CSS.
// Env: PW_CHANNEL=chrome to use Chrome instead of Edge; BASE_URL to point at another dev server.
// Synthetic demo data only. ASCII only, per the user's global rule.

import { mkdirSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:5199";
const SHOTS = process.argv.includes("--shots");
const WIDTHS = [330, 380, 430, 500, 580, 680, 800, 1000, 1400];
const MIN = 60_000;
const OUT = "test-results/fit-sweep";
if (SHOTS) mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "msedge" });

async function run(width, ranges, compare) {
  const ctx = await browser.newContext({ viewport: { width, height: 1000 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?scenario=multi`);
  await page.locator("ha-power-measure-chart .overlay").waitFor();
  await page.waitForTimeout(300);
  const eventStartMs = await page.evaluate(() => window.__mock.eventStartMs);
  const view = () => page.evaluate(() => window.__card._view);
  const drag = async (a, b, mods = []) => {
    const v = await view();
    const box = await page.locator("ha-power-measure-chart .overlay").boundingBox();
    const x = (t) => box.x + ((t - v.startMs) / (v.endMs - v.startMs)) * box.width;
    const y = box.y + box.height / 2;
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.move(x(a), y);
    await page.mouse.down();
    await page.mouse.move((x(a) + x(b)) / 2, y, { steps: 4 });
    await page.mouse.move(x(b), y, { steps: 4 });
    await page.mouse.up();
    for (const m of mods.slice().reverse()) await page.keyboard.up(m);
  };
  for (let i = 0; i < ranges; i++) {
    const start = eventStartMs - i * 150 * MIN;
    await drag(start, start + (55 - i * 5) * MIN, i === 0 ? [] : ["Control"]);
    await page.waitForTimeout(200);
  }
  if (compare) await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.waitForTimeout(250);
  const info = await page.evaluate(() => {
    const card = document.querySelector("ha-power-measure-card");
    const table = card.shadowRoot.querySelector("table.ranges");
    const frame = table.parentElement;
    const first = [...table.querySelectorAll("td.name .nm")].find((n) => n.offsetParent !== null);
    const t0 = performance.now();
    card._fitKey = null; // force a fresh decision so it can be timed
    card._fitTable();
    const ms = performance.now() - t0;
    return {
      fit: table.dataset.fit,
      over: table.offsetWidth - frame.clientWidth,
      cardWidth: card.clientWidth,
      ms,
      name: first ? first.textContent.slice(0, 24) + (first.scrollWidth > first.clientWidth ? " (cut)" : "") : "(dots)",
    };
  });
  if (SHOTS) await page.screenshot({ path: `${OUT}/${ranges}${compare ? "c" : "a"}-${width}.png` });
  await ctx.close();
  return info;
}

for (const [ranges, compare] of [[2, false], [2, true], [3, true]]) {
  console.log(`--- ${ranges} ranges, ${compare ? "compare" : "add up"}`);
  for (const width of WIDTHS) {
    const i = await run(width, ranges, compare);
    console.log(
      `${String(width).padStart(5)}px  card ${String(i.cardWidth).padStart(4)}  over ${String(i.over).padStart(4)}  ` +
        `${i.ms.toFixed(1).padStart(5)} ms  ${(i.fit || "(everything)").padEnd(22)} first name: ${i.name}`,
    );
  }
}
await browser.close();

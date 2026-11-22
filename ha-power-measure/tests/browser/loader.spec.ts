import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

// The stable loader lets HA update by replacing one file (no resource edits).
// Tested with a stub bundle so it does not depend on a build.

const LOADER_URL = "**/local/ha-power-measure/ha-power-measure-loader.js";
const BUNDLE_URL = "**/local/ha-power-measure/ha-power-measure.js*";

test("loader fetches the bundle with a fresh cache-busting query each page load", async ({ page }) => {
  const loader = await readFile("loader/ha-power-measure-loader.js", "utf8");
  const requested: string[] = [];
  await page.route(LOADER_URL, (r) => r.fulfill({ contentType: "text/javascript", body: loader }));
  await page.route(BUNDLE_URL, (r) => {
    requested.push(r.request().url());
    return r.fulfill({
      contentType: "text/javascript",
      body: "if (!customElements.get('x-loader-stub')) customElements.define('x-loader-stub', class extends HTMLElement {});",
    });
  });

  for (let i = 0; i < 2; i++) {
    await page.goto("/");
    await page.evaluate(() => {
      const s = document.createElement("script");
      s.type = "module";
      s.src = "/local/ha-power-measure/ha-power-measure-loader.js";
      document.head.appendChild(s);
    });
    await expect.poll(() => page.evaluate(() => !!customElements.get("x-loader-stub"))).toBe(true);
    await page.waitForTimeout(5); // make sure Date.now() moves between loads
  }
  expect(requested).toHaveLength(2);
  const stamps = requested.map((u) => new URL(u).searchParams.get("t"));
  expect(stamps[0]).toMatch(/^\d{13}$/);
  expect(stamps[1]).not.toBe(stamps[0]);
});

test("a missing bundle logs an error and throws nothing", async ({ page }) => {
  const loader = await readFile("loader/ha-power-measure-loader.js", "utf8");
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  await page.route(LOADER_URL, (r) => r.fulfill({ contentType: "text/javascript", body: loader }));
  await page.route(BUNDLE_URL, (r) => r.fulfill({ status: 404, body: "nope" }));
  await page.goto("/");
  await page.evaluate(() => {
    const s = document.createElement("script");
    s.type = "module";
    s.src = "/local/ha-power-measure/ha-power-measure-loader.js";
    document.head.appendChild(s);
  });
  await expect.poll(() => consoleErrors.some((m) => m.includes("could not load the card bundle"))).toBe(true);
  expect(pageErrors).toEqual([]);
});

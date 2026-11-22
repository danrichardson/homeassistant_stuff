import { defineConfig } from "@playwright/test";

// Uses the Edge/Chrome already installed on the machine, so no browser download.
// Set PW_CHANNEL=chrome to use Chrome instead.
export default defineConfig({
  testDir: "tests/browser",
  // The first requests hit a cold Vite dev server (6 workers at once), which can take 20-30 s.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:5199",
    channel: process.env.PW_CHANNEL ?? "msedge",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:5199",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});

import { defineConfig } from "vite";

// Local demo server: a simulated Home Assistant host with SYNTHETIC data only.
export default defineConfig({
  root: "dev",
  server: { port: 5199, strictPort: true },
});

import { defineConfig } from "vite";

// Production build: ONE self-contained ES module, no runtime CDN, loadable as a
// Home Assistant dashboard resource (type: module).
export default defineConfig({
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: () => "ha-power-measure.js",
    },
  },
});

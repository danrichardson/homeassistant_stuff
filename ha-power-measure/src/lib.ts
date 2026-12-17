// Library entry (0.9.0, for Hearth, Dan 2026-11-30: "feel free to propose extensions to power-measure so we can use it
// directly"). Another bundle builds these in from this folder; nothing here registers an element or touches `window`.
// The chart's colours are Home Assistant's theme variables (--primary-color, --divider-color, --secondary-text-color,
// --primary-text-color, --secondary-background-color, --card-background-color): set them on an ancestor to restyle it.
export { PowerMeasureChart } from "./chart/history-chart";
export type { RangesChangedDetail, ViewChangedDetail, ZoomSelectedDetail } from "./chart/history-chart";
export type { ChartSeries, ChartPoint } from "./chart/scales";
export type { TimeRange } from "./data/types";
export { formatClock, formatDuration, formatKwh } from "./ui/format";

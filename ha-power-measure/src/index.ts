// Bundle entry: registers ONE namespaced custom card element. Nothing else is
// global. Removing the dashboard resource removes the card and restores the
// native more-info history exactly as it was.

import { PowerMeasureCard } from "./card/power-measure-card";

const TAG = "ha-power-measure-card";

if (!customElements.get(TAG)) {
  customElements.define(TAG, PowerMeasureCard);
}

interface CustomCardEntry {
  type: string;
  name: string;
  description: string;
  preview?: boolean;
}
const w = window as unknown as { customCards?: CustomCardEntry[] };
w.customCards = w.customCards ?? [];
if (!w.customCards.some((c) => c.type === TAG)) {
  w.customCards.push({
    type: TAG,
    name: "Power Measure",
    description: "Drag-select time ranges on a history graph to get energy (kWh) and cost, volume, average / lowest / highest, or the increase of a running total.",
    preview: false,
  });
}

export { PowerMeasureCard };

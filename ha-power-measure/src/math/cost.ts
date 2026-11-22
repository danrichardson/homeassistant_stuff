// Flat-rate cost estimate. This is an ESTIMATE, not a bill: it excludes fixed
// charges, taxes, tiered / time-of-use rates and demand charges.

export type RateCheck = { ok: true; rate: number } | { ok: false; reason: string };

/** Validate a configured $/kWh. undefined means "no rate configured" (cost omitted). */
export function checkRate(rate: unknown): RateCheck | null {
  if (rate === undefined || rate === null || rate === "") return null;
  if (typeof rate !== "number" || !Number.isFinite(rate)) {
    return { ok: false, reason: "cost_per_kwh must be a finite number" };
  }
  if (rate < 0) return { ok: false, reason: "cost_per_kwh must not be negative" };
  return { ok: true, rate };
}

/** Cost for `kwh` at `rate`. Returns null if either input is unusable. */
export function estimateCost(kwh: number | null, rate: number | null): number | null {
  if (kwh === null || rate === null) return null;
  if (!Number.isFinite(kwh) || !Number.isFinite(rate) || rate < 0) return null;
  return kwh * rate;
}

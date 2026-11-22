import { describe, expect, it } from "vitest";
import { describeFetchError, fetchRawHistory, fetchStatisticsBins, type HassLike } from "../../src/data/ha-history";
import { normalizeEpochMs, normalizeRawHistory, normalizeStatistics } from "../../src/data/normalize";

const NOV19_11Z_S = Date.UTC(2026, 10, 19, 11, 0) / 1000; // epoch SECONDS
const NOV19_11Z_MS = NOV19_11Z_S * 1000;

describe("epoch normalization (seconds vs milliseconds)", () => {
  it("treats history `lu` seconds and statistics `start` ms as the same instant", () => {
    expect(normalizeEpochMs(NOV19_11Z_S)).toBe(NOV19_11Z_MS);
    expect(normalizeEpochMs(NOV19_11Z_MS)).toBe(NOV19_11Z_MS);
  });

  it("keeps fractional seconds as rounded milliseconds", () => {
    expect(normalizeEpochMs(NOV19_11Z_S + 0.4567)).toBe(NOV19_11Z_MS + 457);
  });

  it("accepts numeric strings and ISO strings, rejects junk", () => {
    expect(normalizeEpochMs(String(NOV19_11Z_S))).toBe(NOV19_11Z_MS);
    expect(normalizeEpochMs("2026-11-19T11:00:00+00:00")).toBe(NOV19_11Z_MS);
    expect(normalizeEpochMs("")).toBeNull();
    expect(normalizeEpochMs("nope")).toBeNull();
    expect(normalizeEpochMs(null)).toBeNull();
    expect(normalizeEpochMs(Number.NaN)).toBeNull();
    expect(normalizeEpochMs({})).toBeNull();
  });

  it("a seconds/ms mix-up would change energy by 1000x; the sane range guards it", () => {
    // 2026 in ms is ~1.78e12; in seconds ~1.78e9. Both land in 2026.
    const year = (ms: number) => new Date(ms).getUTCFullYear();
    expect(year(normalizeEpochMs(NOV19_11Z_S)!)).toBe(2026);
    expect(year(normalizeEpochMs(NOV19_11Z_MS)!)).toBe(2026);
  });
});

describe("raw history rows", () => {
  it("parses the compact format and turns non-numeric states into gaps (null)", () => {
    const rows = [
      { s: "685.8", lu: NOV19_11Z_S, a: {} },
      { s: "unavailable", lu: NOV19_11Z_S + 60 },
      { s: "0", lu: NOV19_11Z_S + 120 },
      { s: "unknown", lu: NOV19_11Z_S + 180 },
    ];
    expect(normalizeRawHistory(rows, 1)).toEqual([
      { timeMs: NOV19_11Z_MS, value: 685.8 },
      { timeMs: NOV19_11Z_MS + 60_000, value: null },
      { timeMs: NOV19_11Z_MS + 120_000, value: 0 },
      { timeMs: NOV19_11Z_MS + 180_000, value: null },
    ]);
  });

  it("uses `lc` when `lu` is omitted (HA omits lu when equal to lc)", () => {
    expect(normalizeRawHistory([{ s: "100", lc: NOV19_11Z_S }], 1)).toEqual([
      { timeMs: NOV19_11Z_MS, value: 100 },
    ]);
  });

  it("understands the non-compact format with ISO timestamps", () => {
    const rows = [{ state: "2.5", last_updated: "2026-11-19T11:00:00.000Z" }];
    expect(normalizeRawHistory(rows, 1000)).toEqual([{ timeMs: NOV19_11Z_MS, value: 2500 }]);
  });

  it("applies the unit factor (kW -> W)", () => {
    expect(normalizeRawHistory([{ s: "2.4", lu: NOV19_11Z_S }], 1000)[0]!.value).toBe(2400);
  });

  it("drops rows without a usable timestamp and tolerates garbage input", () => {
    expect(normalizeRawHistory([{ s: "5" }, null, 7, { s: "5", lu: "x" }], 1)).toEqual([]);
    expect(normalizeRawHistory(undefined, 1)).toEqual([]);
    expect(normalizeRawHistory({}, 1)).toEqual([]);
  });
});

describe("statistics rows", () => {
  it("parses ms start/end with mean and keeps null means as gaps", () => {
    const rows = [
      { start: NOV19_11Z_MS, end: NOV19_11Z_MS + 300_000, mean: 1200 },
      { start: NOV19_11Z_MS + 300_000, end: NOV19_11Z_MS + 600_000, mean: null },
    ];
    expect(normalizeStatistics(rows, "statistics_5minute", 1)).toEqual([
      { startMs: NOV19_11Z_MS, endMs: NOV19_11Z_MS + 300_000, meanValue: 1200, minValue: null, maxValue: null, source: "statistics_5minute" },
      { startMs: NOV19_11Z_MS + 300_000, endMs: NOV19_11Z_MS + 600_000, meanValue: null, minValue: null, maxValue: null, source: "statistics_5minute" },
    ]);
  });

  it("also copes with a seconds-based start/end and drops inverted bins", () => {
    const rows = [
      { start: NOV19_11Z_S, end: NOV19_11Z_S + 300, mean: 10 },
      { start: NOV19_11Z_S + 300, end: NOV19_11Z_S, mean: 10 },
    ];
    const out = normalizeStatistics(rows, "statistics_hour", 1);
    expect(out).toHaveLength(1);
    expect(out[0]!.endMs - out[0]!.startMs).toBe(300_000);
  });
});

describe("HA WebSocket adapters (mocked hass.callWS)", () => {
  const range = { startMs: NOV19_11Z_MS, endMs: NOV19_11Z_MS + 3_600_000 };
  const mkHass = (reply: unknown) => {
    const calls: Record<string, unknown>[] = [];
    const hass = {
      states: {},
      callWS: async <T,>(msg: Record<string, unknown>): Promise<T> => {
        calls.push(msg);
        return reply as T;
      },
    } as HassLike;
    return { hass, calls };
  };

  it("requests one entity, read-only, with a start-time anchor", async () => {
    const { hass, calls } = mkHass({ "sensor.p": [{ s: "100", lu: NOV19_11Z_S }] });
    const states = await fetchRawHistory(hass, "sensor.p", range, 1);
    expect(states).toEqual([{ timeMs: NOV19_11Z_MS, value: 100 }]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      type: "history/history_during_period",
      entity_ids: ["sensor.p"],
      include_start_time_state: true,
      minimal_response: true,
      no_attributes: true,
      start_time: "2026-11-19T11:00:00.000Z",
      end_time: "2026-11-19T12:00:00.000Z",
    });
  });

  it("requests mean statistics for the chosen period", async () => {
    const { hass, calls } = mkHass({
      "sensor.p": [{ start: NOV19_11Z_MS, end: NOV19_11Z_MS + 300_000, mean: 5 }],
    });
    const bins = await fetchStatisticsBins(hass, "sensor.p", range, "5minute", 1);
    expect(bins[0]).toMatchObject({ meanValue: 5, source: "statistics_5minute" });
    expect(calls[0]).toMatchObject({
      type: "recorder/statistics_during_period",
      statistic_ids: ["sensor.p"],
      period: "5minute",
      types: ["mean", "min", "max"],
    });
  });

  it("an entity missing from the reply yields an empty list, not an error", async () => {
    const { hass } = mkHass({});
    expect(await fetchRawHistory(hass, "sensor.p", range, 1)).toEqual([]);
    expect(await fetchStatisticsBins(hass, "sensor.p", range, "hour", 1)).toEqual([]);
  });

  it("maps errors to short friendly messages", () => {
    expect(describeFetchError({ code: "unauthorized" })).toMatch(/Not permitted/);
    expect(describeFetchError({ code: "unknown_command" })).toMatch(/recorder/);
    expect(describeFetchError(new Error("boom"))).toMatch(/boom/);
    expect(describeFetchError(null)).toMatch(/Could not load/);
  });
});

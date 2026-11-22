// SYNTHETIC power data for the local demo and tests. Not real sensor data.
//
// A 1-minute "minute average" load shaped like the screenshot: a low baseline,
// a small bump, a dip, a ~2.4 kW plateau, then a drop to a standby trickle.
// Everything is defined relative to an event start `E` so tests are
// independent of the wall clock.

export const MIN = 60_000;

/** [minutes relative to event start, value] keyframes, linearly interpolated. */
const KEYFRAMES: ReadonlyArray<readonly [number, number]> = [
  [-1000, 630],
  [-45, 630],
  [-35, 640],
  [-30, 1150],
  [-20, 1150],
  [-8, 560],
  [0, 560],
  [6, 2440],
  [35, 2440],
  [39, 2360],
  [48, 2360],
  [53, 85],
  [100000, 85],
];

export type Profile = (minutesFromEvent: number) => number;

function interpolate(frames: ReadonlyArray<readonly [number, number]>): Profile {
  return (m) => {
    const first = frames[0]!;
    if (m <= first[0]) return first[1];
    for (let i = 1; i < frames.length; i++) {
      const [t1, w1] = frames[i]!;
      const [t0, w0] = frames[i - 1]!;
      if (m <= t1) return w0 + ((w1 - w0) * (m - t0)) / (t1 - t0);
    }
    return frames[frames.length - 1]![1];
  };
}

/** The main synthetic load (like the "grid use" channel in the reference screenshot). */
export const profileWatts: Profile = interpolate(KEYFRAMES);

/** Three more synthetic channels with clearly different shapes, for the multi-series demo. */
export const PROFILE_SOLAR: Profile = interpolate([
  [-1000, 0], [-300, 0], [-240, 900], [-120, 1500], [20, 1500], [60, 300], [90, 0], [100000, 0],
]);
export const PROFILE_GRID_TO_AC: Profile = interpolate([
  [-1000, 610], [-10, 610], [0, 640], [8, 2290], [36, 2290], [50, 2200], [56, 600], [100000, 600],
]);
export const PROFILE_INVERTER: Profile = interpolate([[-1000, 615], [-100, 615], [-99.99, 700], [100000, 700]]);

export interface MinuteSample {
  timeMs: number; // start of the minute; the value holds for 60 s
  value: number;
}

/** One state per minute over [startMs, endMs), rounded to 0.1 W like a real sensor. */
export function generateMinutes(
  startMs: number,
  endMs: number,
  eventStartMs: number,
  profile: Profile = profileWatts,
): MinuteSample[] {
  const out: MinuteSample[] = [];
  const first = Math.ceil(startMs / MIN) * MIN;
  for (let t = first; t < endMs; t += MIN) {
    const value = Math.round(profile((t - eventStartMs) / MIN) * 10) / 10;
    out.push({ timeMs: t, value });
  }
  return out;
}

/**
 * Independent ground truth for tests: each minute-state is held for 60 s,
 * summed with a plain loop (deliberately NOT using the app's integrator).
 */
export function expectedKwh(samples: readonly MinuteSample[], startMs: number, endMs: number): number {
  let wattSeconds = 0;
  for (const s of samples) {
    const a = Math.max(s.timeMs, startMs);
    const b = Math.min(s.timeMs + MIN, endMs);
    if (b > a) wattSeconds += s.value * ((b - a) / 1000);
  }
  return wattSeconds / 3_600_000;
}

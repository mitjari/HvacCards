import type { ResolvedTank } from './system';

type Rgb = readonly [number, number, number];

/**
 * Temperature colour ramp, anchored at fractions of the min_temp..max_temp span so a different range stretches it rather than clipping it.
 * At 20..80 the blue-to-warm crossing sits at 33-38 °C, keeping the 40-60 °C working band in clear orange.
 * Literal colours on purpose: they encode physical meaning and must not flip with the theme.
 */
const RAMP: ReadonlyArray<readonly [number, Rgb]> = [
  [0.0, [18, 80, 143]],
  [0.133, [58, 128, 196]],
  [0.217, [147, 166, 182]],
  [0.3, [235, 164, 92]],
  [0.533, [228, 131, 46]],
  [0.7, [217, 97, 31]],
  [0.85, [203, 67, 38]],
  [1.0, [188, 43, 43]],
];

export const UNAVAILABLE_COLOR = '#888780';

/** A probe reading at a height in the tank; `temperature` is null when the probe is unavailable. */
export interface ProbeReading {
  position: number;
  temperature: number | null;
}

function hex(rgb: readonly number[]): string {
  return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function rampColor(fraction: number): string {
  const x = Math.max(0, Math.min(1, fraction));
  for (let i = 1; i < RAMP.length; i++) {
    const [bFraction, bRgb] = RAMP[i];
    if (x <= bFraction) {
      const [aFraction, aRgb] = RAMP[i - 1];
      const t = (x - aFraction) / (bFraction - aFraction);
      return hex(aRgb.map((a, j) => a + (bRgb[j] - a) * t));
    }
  }
  return hex(RAMP[RAMP.length - 1][1]);
}

export function temperatureColor(temperature: number | null, tank: ResolvedTank): string {
  if (temperature == null || !Number.isFinite(temperature)) {
    return UNAVAILABLE_COLOR;
  }
  return rampColor((temperature - tank.min_temp) / (tank.max_temp - tank.min_temp));
}

/** Linear interpolation between available probes (sorted by position), clamped to the outermost readings. */
export function temperatureAt(readings: readonly ProbeReading[], position: number): number | null {
  const points = readings.filter((r): r is { position: number; temperature: number } => r.temperature != null);
  if (!points.length) {
    return null;
  }
  if (position <= points[0].position) {
    return points[0].temperature;
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (position <= b.position) {
      return a.temperature + (b.temperature - a.temperature) * ((position - a.position) / (b.position - a.position));
    }
  }
  return points[points.length - 1].temperature;
}

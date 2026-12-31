import type { WindowsLineMetrics } from './TableTextLayout';

export function defaultNumberBaselineOffset(
  points: number,
  lineIndex: number,
  metrics: WindowsLineMetrics,
): number | undefined {
  const { unitsPerEm, ascent, descent } = metrics;
  if (
    !Number.isFinite(points) ||
    points < 1 ||
    points > 512 ||
    !Number.isInteger(lineIndex) ||
    lineIndex < 0 ||
    !Number.isFinite(unitsPerEm) ||
    unitsPerEm < 16 ||
    unitsPerEm > 16384 ||
    !Number.isFinite(ascent) ||
    !Number.isFinite(descent) ||
    ascent < 0 ||
    descent < 0 ||
    ascent + descent <= 0
  )
    return undefined;
  // Native PNG layout rounds cumulative line advance in slide pixels. Point
  // paragraph spacing is added separately by the caller, outside this rounding.
  return Math.round(((lineIndex + ascent / (ascent + descent)) * points * 1.2 * 4) / 3);
}

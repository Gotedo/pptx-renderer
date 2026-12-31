import { defaultNumberBaselineOffset } from './NumberedTextLayout';
import type { WindowsLineMetrics } from './TableTextLayout';

/** Native default single lines share the Windows-ascent raster baseline of
 * numbered text. Anchor space remains fractional and may be negative. */
export function singleLineBaselineOffset(
  points: number,
  anchor: 't' | 'ctr' | 'b',
  available: number,
  metrics: WindowsLineMetrics,
): number | undefined {
  if (!Number.isFinite(available) || available < 0) return undefined;
  const baseline = defaultNumberBaselineOffset(points, 0, metrics);
  if (baseline === undefined) return undefined;
  const extra = available - points * 1.6;
  return baseline + (anchor === 'b' ? extra : anchor === 'ctr' ? extra / 2 : 0);
}

/** Uniform percentage line cells retain fractional flow advances, but native PNG
 * text paint rounds each cumulative baseline in slide pixels. The caller limits
 * this to top-anchored Latin paragraphs with verified 3/4-cell font baselines. */
export function percentageLineCell(
  points: number,
  ratio: number,
  advance: number,
): { height: number; baseline: number } | undefined {
  if (
    !Number.isFinite(points) ||
    points < 1 ||
    points > 512 ||
    !Number.isFinite(ratio) ||
    ratio <= 1 ||
    ratio > 1.5 ||
    !Number.isFinite(advance) ||
    advance < 0
  )
    return undefined;
  const height = points * 1.6 * ratio;
  return { height, baseline: Math.round(advance + height * 0.75) };
}

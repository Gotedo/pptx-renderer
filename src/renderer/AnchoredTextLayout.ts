export interface NativeAnchoredFrame {
  top: number;
  height: number;
  anchor: 't' | 'ctr' | 'b';
}

export interface NativeAnchoredCell {
  height: number;
  offset: number;
  lines: number;
  before: number;
  after: number;
  /** Descent within the font's default Office line unit, before raster rounding. */
  trimDescent?: number;
}

/** Anchor the logical block before quantizing its cumulative baseline grid.
 * CSS line-box rounding and integer Canvas descents are separate from this height. */
export function resolveAnchoredTextLayout(
  frame: NativeAnchoredFrame,
  cells: readonly NativeAnchoredCell[],
): { origin: number; blockHeight: number; offsets: number[] } | undefined {
  if (
    !Number.isFinite(frame.top) ||
    !Number.isFinite(frame.height) ||
    frame.height < 0 ||
    !cells.length
  )
    return;
  const factor =
    frame.anchor === 't' ? 0 : frame.anchor === 'ctr' ? 0.5 : frame.anchor === 'b' ? 1 : undefined;
  if (factor === undefined) return;
  const offsets: number[] = [];
  let blockHeight = 0;
  for (const cell of cells) {
    if (
      !Number.isFinite(cell.height) ||
      cell.height <= 0 ||
      !Number.isFinite(cell.offset) ||
      !Number.isInteger(cell.lines) ||
      cell.lines <= 0 ||
      !Number.isFinite(cell.before) ||
      !Number.isFinite(cell.after) ||
      (cell.trimDescent !== undefined &&
        (!Number.isFinite(cell.trimDescent) || cell.trimDescent < 0))
    )
      return;
    const after =
      cell.trimDescent === undefined
        ? cell.after
        : -Math.max(0, cell.height * 0.25 - cell.trimDescent);
    offsets.push(blockHeight + cell.before);
    blockHeight += cell.before + cell.lines * cell.height + after;
  }
  const origin = frame.top + factor * (frame.height - blockHeight);
  return Number.isFinite(origin) && Number.isFinite(blockHeight)
    ? { origin, blockHeight, offsets }
    : undefined;
}

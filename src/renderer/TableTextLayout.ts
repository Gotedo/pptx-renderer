export type ParagraphFontAlignment = 'auto' | 'base' | 't' | 'ctr' | 'b';

export interface WindowsLineMetrics {
  unitsPerEm: number;
  ascent: number;
  descent: number;
}

/** Explicit font-box alignment rounds the line and font separately in slide
 * raster units. Default/baseline alignment keeps the existing text layout. */
export function tableBaselineOffset(
  points: number,
  alignment: ParagraphFontAlignment,
  metrics: WindowsLineMetrics,
): number | undefined {
  const { unitsPerEm, ascent, descent } = metrics;
  if (
    !Number.isFinite(points) ||
    points < 1 ||
    points > 512 ||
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
  const size = (points * 4) / 3;
  const line = Number((size * 1.2).toFixed(3));
  const a = (ascent * size) / unitsPerEm,
    d = (descent * size) / unitsPerEm;
  switch (alignment) {
    case 'auto':
    case 'base':
      return undefined;
    case 't':
      return Math.round(a);
    case 'ctr':
      return Math.floor(Math.ceil(line) / 2) + Math.round((a - d) / 2);
    case 'b':
      return Math.ceil(line) - Math.ceil(d);
  }
}

/** Paint a uniform, single-line cell after all table fonts and rows have settled.
 * The cell/row geometry and inline advances remain owned by normal table layout. */
export function alignSingleLineTableText(input: {
  cell: HTMLElement;
  paragraph: HTMLElement;
  runs: readonly HTMLElement[];
  points: number;
  alignment: ParagraphFontAlignment;
  metrics: WindowsLineMetrics;
  slideRoot: HTMLElement;
  slideHeight: number;
}): boolean {
  const { cell, paragraph, runs, points, alignment, metrics, slideRoot, slideHeight } = input;
  const baseline = tableBaselineOffset(points, alignment, metrics);
  if (baseline === undefined || !runs.length || !cell.isConnected || !slideRoot.contains(cell))
    return false;
  const root = slideRoot.getBoundingClientRect(),
    scale = root.height / slideHeight;
  if (!Number.isFinite(scale) || scale <= 0) return false;
  const paraCss = getComputedStyle(paragraph);
  if (parseFloat(paraCss.marginTop) || parseFloat(paraCss.marginBottom)) return false;
  let lineTop: number | undefined;
  const visible = runs.filter((run) => !!run.textContent?.trim());
  if (!visible.length) return false;
  for (const run of visible) {
    if ([...run.childNodes].some((node) => node.nodeType !== Node.TEXT_NODE)) return false;
    const range = document.createRange();
    range.selectNodeContents(run);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length !== 1) return false;
    if (lineTop !== undefined && Math.abs(rects[0].top - lineTop) > 0.05 * scale) return false;
    lineTop = rects[0].top;
  }
  const css = getComputedStyle(cell),
    box = cell.getBoundingClientRect();
  const top = parseFloat(css.paddingTop) || 0,
    bottom = parseFloat(css.paddingBottom) || 0;
  const available = box.height / scale - top - bottom,
    line = ((points * 4) / 3) * 1.2;
  if (available + 0.02 < line) return false;
  const extra =
    css.verticalAlign === 'middle'
      ? (available - line) / 2
      : css.verticalAlign === 'bottom'
        ? available - line
        : 0;
  const origin = (box.top - root.top) / scale + top + extra;
  const target = origin + baseline;
  const marker = document.createElement('span');
  marker.style.cssText =
    'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline;margin:0;padding:0;border:0';
  visible[0].after(marker);
  const current = (marker.getBoundingClientRect().top - root.top) / scale;
  marker.remove();
  if (!Number.isFinite(current)) return false;
  for (const run of visible) {
    run.style.position = 'relative';
    run.style.top = `${target - current}px`;
  }
  return true;
}

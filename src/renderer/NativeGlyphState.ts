import type { RenderContext } from './RenderContext';

export interface NativeFontReference {
  family: string;
  bold: boolean;
  italic: boolean;
  units: number;
  points: number;
}
export interface ParagraphGrid {
  height: number;
  offset: number;
  first: HTMLElement;
  paragraph: HTMLElement;
}

/** Record only inspected physical faces; the slide owns this pending paint list. */
export function recordNativeGlyphParagraph(
  paragraph: HTMLElement,
  runs: readonly { element: HTMLElement; bold: boolean; italic: boolean }[],
  family: string,
  height: number,
  offset: number,
  ctx: Pick<RenderContext, 'nativeGlyphRuns' | 'fontFaceMetrics'>,
): void {
  if (!ctx.nativeGlyphRuns || !(height > 0) || !Number.isFinite(height) || !Number.isFinite(offset))
    return;
  // A leading empty run can own an empty physical line. Retain DOM paint until
  // that line's position has an independently verified native grid.
  const first = runs[0]?.element;
  if (!first?.textContent?.trim()) return;
  const grid = { height, offset, first, paragraph };
  for (const run of runs) {
    const metrics = ctx.fontFaceMetrics?.(family, run.bold, run.italic);
    const units = metrics?.lineMetrics?.unitsPerEm;
    const size = /^(\d+(?:\.\d+)?)pt$/.exec(run.element.style.fontSize);
    if (
      !units ||
      !size ||
      !metrics?.hasGlyph ||
      metrics.syntheticBold !== false ||
      (run.italic && metrics.syntheticItalic !== false)
    )
      continue;
    ctx.nativeGlyphRuns.push({
      element: run.element,
      hasGlyph: metrics.hasGlyph,
      grid,
      reference: { family, bold: run.bold, italic: run.italic, units, points: Number(size[1]) },
    });
  }
}

export interface NativeGlyphRun {
  element: HTMLElement;
  hasGlyph: (codePoint: number) => boolean | undefined;
  reference: NativeFontReference;
  grid: ParagraphGrid;
}

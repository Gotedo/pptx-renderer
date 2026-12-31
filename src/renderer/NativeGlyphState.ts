import type { RenderContext } from './RenderContext';
import type { NativeAnchoredFrame } from './AnchoredTextLayout';

export interface NativeFontReference {
  family: string;
  bold: boolean;
  italic: boolean;
  units: number;
  points: number;
}
export interface NativeHorizontalFrame {
  left: number;
  width: number;
}
export interface NativeParagraphAnchor {
  frame: NativeAnchoredFrame;
  descent: number;
  trimEdge: boolean;
  horizontalFrame?: NativeHorizontalFrame;
}
export type ParagraphGrid = {
  first: HTMLElement;
  paragraph: HTMLElement;
} & (
  | { mode: 'paragraph'; height: number; offset: number; anchor?: NativeParagraphAnchor }
  | { mode: 'single'; horizontalFrame?: NativeHorizontalFrame }
);

type PaintRun = { element: HTMLElement; bold: boolean; italic: boolean };
type PaintContext = Pick<RenderContext, 'nativeGlyphRuns' | 'fontFaceMetrics'>;

/** Record only inspected physical faces; the slide owns this pending paint list. */
export function recordNativeGlyphParagraph(
  paragraph: HTMLElement,
  runs: readonly PaintRun[],
  family: string,
  height: number,
  offset: number,
  ctx: PaintContext,
  anchor?: NativeParagraphAnchor,
): void {
  if (!ctx.nativeGlyphRuns || !(height > 0) || !Number.isFinite(height) || !Number.isFinite(offset))
    return;
  // A leading empty run can own an empty physical line. Retain DOM paint until
  // that line's position has an independently verified native grid.
  const first = runs[0]?.element;
  if (!first?.textContent?.trim()) return;
  if (
    anchor &&
    (!Number.isFinite(anchor.frame.top) ||
      !Number.isFinite(anchor.frame.height) ||
      anchor.frame.height < 0 ||
      !['t', 'ctr', 'b'].includes(anchor.frame.anchor) ||
      !Number.isFinite(anchor.descent) ||
      anchor.descent < 0)
  )
    return;
  recordRuns(
    runs,
    family,
    {
      mode: 'paragraph',
      height,
      offset,
      first,
      paragraph,
      ...(anchor ? { anchor: { ...anchor, frame: { ...anchor.frame } } } : {}),
    },
    ctx,
  );
}

/** A verified single line keeps its connected baseline, including center/bottom
 * anchors. Its authored horizontal frame avoids CSS's 1/64px layout rounding. */
export function recordNativeGlyphSingleLine(
  paragraph: HTMLElement,
  runs: readonly PaintRun[],
  family: string,
  horizontalFrame: NativeHorizontalFrame | undefined,
  ctx: PaintContext,
): void {
  const first = runs[0]?.element;
  if (!ctx.nativeGlyphRuns || !first?.textContent?.trim()) return;
  const frame =
    horizontalFrame &&
    Number.isFinite(horizontalFrame.left) &&
    Number.isFinite(horizontalFrame.width) &&
    horizontalFrame.width > 0
      ? { ...horizontalFrame }
      : undefined;
  recordRuns(
    runs,
    family,
    { mode: 'single', first, paragraph, ...(frame ? { horizontalFrame: frame } : {}) },
    ctx,
  );
}

function recordRuns(
  runs: readonly PaintRun[],
  family: string,
  grid: ParagraphGrid,
  ctx: PaintContext,
): void {
  const pending = ctx.nativeGlyphRuns;
  if (!pending) return;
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
    const entry = {
      element: run.element,
      hasGlyph: metrics.hasGlyph,
      grid,
      reference: { family, bold: run.bold, italic: run.italic, units, points: Number(size[1]) },
    };
    // One physical text run owns one paint. A later single-line alignment can
    // replace the earlier body grid without painting its antialiasing twice.
    const index = pending.findIndex((item) => item.element === run.element);
    if (index < 0) pending.push(entry);
    else pending[index] = entry;
  }
}

export interface NativeGlyphRun {
  element: HTMLElement;
  hasGlyph: (codePoint: number) => boolean | undefined;
  reference: NativeFontReference;
  grid: ParagraphGrid;
}

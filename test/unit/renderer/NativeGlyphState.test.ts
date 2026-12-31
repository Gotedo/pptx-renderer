import { describe, expect, it } from 'vitest';
import {
  recordNativeGlyphParagraph,
  recordNativeGlyphSingleLine,
  type NativeGlyphRun,
} from '../../../src/renderer/NativeGlyphState';
import type { FontFaceMetrics } from '../../../src/renderer/ConfiguredFontLoader';

function fixture(overrides: Partial<FontFaceMetrics> = {}) {
  const paragraph = document.createElement('div');
  const element = document.createElement('span');
  element.style.fontSize = '20pt';
  element.textContent = 'AV';
  paragraph.append(element);
  const ctx = {
    nativeGlyphRuns: [] as NativeGlyphRun[],
    fontFaceMetrics: () => ({
      syntheticBold: false,
      syntheticItalic: false,
      lineMetrics: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      hasGlyph: () => true,
      ...overrides,
    }),
  };
  return { paragraph, element, runs: [{ element, bold: false, italic: false }], ctx };
}

describe('native glyph paragraph ownership', () => {
  it('replaces an earlier body registration with one single-line paint', () => {
    const { paragraph, runs, ctx } = fixture();
    recordNativeGlyphParagraph(paragraph, runs, 'Fixture', 32, 25.6, ctx);
    recordNativeGlyphSingleLine(paragraph, runs, 'Fixture', { left: 30.13, width: 299.744 }, ctx);
    expect(ctx.nativeGlyphRuns).toHaveLength(1);
    expect(ctx.nativeGlyphRuns[0].grid).toMatchObject({
      mode: 'single',
      horizontalFrame: { left: 30.13, width: 299.744 },
    });
    expect(ctx.nativeGlyphRuns[0].reference).toEqual({
      family: 'Fixture',
      bold: false,
      italic: false,
      units: 1000,
      points: 20,
    });
  });

  it('retains adjacent runs and the shared single-line frame without duplicate paint', () => {
    const { paragraph, runs, ctx } = fixture();
    const second = document.createElement('span');
    second.style.fontSize = '20pt';
    second.textContent = ' AV';
    paragraph.append(second);
    runs.push({ element: second, bold: false, italic: false });
    recordNativeGlyphSingleLine(paragraph, runs, 'Fixture', undefined, ctx);
    recordNativeGlyphSingleLine(paragraph, runs, 'Fixture', undefined, ctx);
    expect(ctx.nativeGlyphRuns).toHaveLength(2);
    expect(ctx.nativeGlyphRuns[0].grid).toBe(ctx.nativeGlyphRuns[1].grid);
  });

  it('records an anchored physical line descent without duplicating a paragraph run', () => {
    const { paragraph, runs, ctx } = fixture();
    recordNativeGlyphParagraph(paragraph, runs, 'Fixture', 48, 36, ctx);
    recordNativeGlyphParagraph(paragraph, runs, 'Fixture', 48, 36, ctx, {
      frame: { top: 20.17, height: 190.4, anchor: 'b' },
      descent: 6.4,
      trimEdge: true,
      horizontalFrame: { left: 30.13, width: 200.4 },
    });
    expect(ctx.nativeGlyphRuns).toHaveLength(1);
    expect(ctx.nativeGlyphRuns[0].grid).toMatchObject({
      mode: 'paragraph',
      anchor: {
        frame: { top: 20.17, height: 190.4, anchor: 'b' },
        descent: 6.4,
        trimEdge: true,
        horizontalFrame: { left: 30.13, width: 200.4 },
      },
    });
  });

  it.each([
    { frame: { top: 0, height: -1, anchor: 'b' as const }, descent: 6.4, trimEdge: true },
    { frame: { top: NaN, height: 100, anchor: 'ctr' as const }, descent: 6.4, trimEdge: true },
    { frame: { top: 0, height: 100, anchor: 'b' as const }, descent: NaN, trimEdge: false },
  ])('retains the prior registration when anchored metadata is invalid: %j', (anchor) => {
    const { paragraph, runs, ctx } = fixture();
    recordNativeGlyphParagraph(paragraph, runs, 'Fixture', 48, 36, ctx);
    const original = ctx.nativeGlyphRuns[0];
    recordNativeGlyphParagraph(paragraph, runs, 'Fixture', 48, 36, ctx, anchor);
    expect(ctx.nativeGlyphRuns).toEqual([original]);
    expect(ctx.nativeGlyphRuns[0]).toBe(original);
  });

  it.each([
    { syntheticBold: true },
    { syntheticBold: undefined },
    { lineMetrics: undefined },
    { hasGlyph: undefined },
  ])('retains the existing paint when replacement metadata is unsupported: %j', (overrides) => {
    const { paragraph, runs, ctx } = fixture();
    recordNativeGlyphParagraph(paragraph, runs, 'Fixture', 32, 25.6, ctx);
    const original = ctx.nativeGlyphRuns[0];
    const unsupported = {
      ...ctx,
      fontFaceMetrics: () => ({ ...ctx.fontFaceMetrics(), ...overrides }),
    };
    recordNativeGlyphSingleLine(paragraph, runs, 'Fixture', undefined, unsupported);
    expect(ctx.nativeGlyphRuns).toEqual([original]);
  });

  it('retains the leading-empty-line and physical-italic guards', () => {
    const { paragraph, runs, ctx } = fixture({ syntheticItalic: true });
    runs[0].italic = true;
    recordNativeGlyphSingleLine(paragraph, runs, 'Fixture', undefined, ctx);
    expect(ctx.nativeGlyphRuns).toHaveLength(0);
    runs[0].italic = false;
    runs[0].element.textContent = '';
    recordNativeGlyphSingleLine(paragraph, runs, 'Fixture', undefined, ctx);
    expect(ctx.nativeGlyphRuns).toHaveLength(0);
  });

  it.each([
    { left: NaN, width: 100 },
    { left: 0, width: 0 },
    { left: 0, width: Infinity },
  ])('discards invalid exact geometry while retaining the connected baseline: %j', (frame) => {
    const { paragraph, runs, ctx } = fixture();
    recordNativeGlyphSingleLine(paragraph, runs, 'Fixture', frame, ctx);
    expect(ctx.nativeGlyphRuns[0].grid).toMatchObject({ mode: 'single' });
    expect(ctx.nativeGlyphRuns[0].grid).not.toHaveProperty('horizontalFrame');
  });
});

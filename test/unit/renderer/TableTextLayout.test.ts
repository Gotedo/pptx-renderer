import { describe, expect, it } from 'vitest';
import {
  tableBaselineOffset,
  type ParagraphFontAlignment,
} from '../../../src/renderer/TableTextLayout';

describe('native single-line table font alignment', () => {
  const arial = { unitsPerEm: 2048, ascent: 1854, descent: 434 };
  const calligraphy = { unitsPerEm: 2048, ascent: 1900, descent: 666 };
  for (const [font, metrics, expected] of [
    [
      'Arial',
      arial,
      [
        [undefined, undefined, 27, 28, 29],
        [undefined, undefined, 29, 30, 32],
      ],
    ],
    [
      'Calligraphy',
      calligraphy,
      [
        [undefined, undefined, 27, 27, 26],
        [undefined, undefined, 30, 29, 28],
      ],
    ],
  ] as const) {
    for (const [index, points] of [22, 24].entries()) {
      for (const [modeIndex, mode] of (
        ['auto', 'base', 't', 'ctr', 'b'] as ParagraphFontAlignment[]
      ).entries()) {
        it(`reproduces the native baseline for ${font}, ${points}pt, ${mode}`, () => {
          expect(tableBaselineOffset(points, mode, metrics)).toBe(expected[index][modeIndex]);
        });
      }
    }
  }
  it('preserves the separate center rounding at 20pt', () => {
    expect(tableBaselineOffset(20, 'ctr', arial)).toBe(25);
  });
  it.each([0, 0.5, 513, NaN, Infinity])('retains unsupported size %s', (points) => {
    expect(tableBaselineOffset(points, 'ctr', arial)).toBeUndefined();
  });
  it.each([
    { unitsPerEm: 0, ascent: 100, descent: 20 },
    { unitsPerEm: 1000, ascent: -1, descent: 20 },
    { unitsPerEm: 1000, ascent: 100, descent: -1 },
    { unitsPerEm: 1000, ascent: NaN, descent: 20 },
  ])('retains invalid metrics %s', (metrics) => {
    expect(tableBaselineOffset(22, 'ctr', metrics)).toBeUndefined();
  });
});

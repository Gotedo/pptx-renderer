import { describe, expect, it } from 'vitest';
import { defaultNumberBaselineOffset } from '../../../src/renderer/NumberedTextLayout';

const light = { unitsPerEm: 1000, ascent: 986, descent: 256 };

describe('default numbered-paragraph raster baselines', () => {
  it('rounds cumulative line advance in pixels, independently of paragraph spacing', () => {
    expect([0, 1, 2, 3].map((i) => defaultNumberBaselineOffset(18, i, light))).toEqual([
      23, 52, 80, 109,
    ]);
    // Point rounding would move the one-line 24pt Light control down a pixel.
    expect(defaultNumberBaselineOffset(24, 0, light)).toBe(30);
    expect(defaultNumberBaselineOffset(19, 3, light)).toBe(115);
  });

  it('retains Windows ascent ratios above 0.8', () => {
    const arial = { unitsPerEm: 2048, ascent: 1854, descent: 434 };
    expect([0, 1, 2, 3].map((i) => defaultNumberBaselineOffset(28, i, arial))).toEqual([
      36, 81, 126, 171,
    ]);
  });

  it.each([0, -1, NaN, Infinity, 513])('rejects unsupported point size %s', (points) => {
    expect(defaultNumberBaselineOffset(points, 0, light)).toBeUndefined();
  });

  it.each([-1, 0.5, NaN, Infinity])('rejects invalid line index %s', (index) => {
    expect(defaultNumberBaselineOffset(18, index, light)).toBeUndefined();
  });

  it.each([
    { ...light, ascent: NaN },
    { ...light, ascent: -1 },
    { ...light, descent: -1 },
    { ...light, ascent: 0, descent: 0 },
    { ...light, unitsPerEm: 0 },
  ])('rejects invalid native metrics %j', (metrics) => {
    expect(defaultNumberBaselineOffset(18, 0, metrics)).toBeUndefined();
  });
});

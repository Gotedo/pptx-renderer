import { describe, expect, it } from 'vitest';
import { singleLineBaselineOffset } from '../../../src/renderer/SingleLineTextLayout';

const trebuchet = { unitsPerEm: 2048, ascent: 1923, descent: 455 };
const light = { unitsPerEm: 2048, ascent: 1972, descent: 512 };

describe('default single-line anchor baselines', () => {
  it('rounds native Windows ascent ratios in slide pixels', () => {
    expect(singleLineBaselineOffset(36, 't', 270.4, trebuchet)).toBe(47);
    expect(singleLineBaselineOffset(36, 't', 270.4, light)).toBe(46);
    expect(singleLineBaselineOffset(18, 't', 270.4, trebuchet)).toBe(23);
    expect(singleLineBaselineOffset(18, 't', 270.4, light)).toBe(23);
  });
  it('retains fractional anchor space independently of baseline rounding', () => {
    expect(singleLineBaselineOffset(36, 'ctr', 270.4, trebuchet)).toBeCloseTo(153.4);
    expect(singleLineBaselineOffset(36, 'b', 270.4, trebuchet)).toBeCloseTo(259.8);
    expect(singleLineBaselineOffset(36, 'b', 69.05625, trebuchet)).toBeCloseTo(58.45625);
  });
  it('allows a line cell taller than the available frame', () => {
    expect(singleLineBaselineOffset(36, 'b', 54.4, trebuchet)).toBeCloseTo(43.8);
    expect(singleLineBaselineOffset(36, 'ctr', 54.4, trebuchet)).toBeCloseTo(45.4);
  });
  it.each([-1, NaN, Infinity])('rejects invalid frame height %s', (height) => {
    expect(singleLineBaselineOffset(36, 'b', height, trebuchet)).toBeUndefined();
  });
  it.each([0, -1, 513, NaN, Infinity])('retains invalid-size guards for %s', (points) => {
    expect(singleLineBaselineOffset(points, 'b', 60, trebuchet)).toBeUndefined();
  });
  it('retains native font-metric validation', () => {
    expect(singleLineBaselineOffset(36, 'b', 60, { ...trebuchet, descent: -1 })).toBeUndefined();
    expect(singleLineBaselineOffset(36, 'b', 60, { ...trebuchet, unitsPerEm: 0 })).toBeUndefined();
  });
});

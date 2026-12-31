import { describe, expect, it } from 'vitest';
import { percentageLineCell } from '../../../src/renderer/PercentageTextLayout';

describe('percentage-paragraph raster grid', () => {
  it('rounds cumulative paint baselines without rounding line advances', () => {
    const sizes = [30, 30, 18, 30, 30, 20, 30, 30, 20, 30, 30, 10.5];
    let advance = 0;
    const cells = sizes.map((size) => {
      const cell = percentageLineCell(size, 1.1, advance)!;
      advance += cell.height;
      return cell;
    });
    expect(cells.map((c) => c.baseline)).toEqual([
      40, 92, 129, 177, 230, 269, 318, 370, 410, 458, 511, 538,
    ]);
    expect(cells[0].height).toBeCloseTo(52.8);
    expect(advance).toBeCloseTo(542.96);
  });

  it('keeps baseline rounding independent of frame position and scale', () => {
    expect(percentageLineCell(18, 1.1, 0)?.baseline).toBe(24);
    expect(percentageLineCell(18, 1.1, 0)?.height).toBeCloseTo(31.68);
    expect(percentageLineCell(18, 1.5, 43.2)?.baseline).toBe(76);
    expect(percentageLineCell(36, 1.1, 0)?.baseline).toBe(48);
  });

  it.each([0, -1, NaN, Infinity, 513])('rejects unsupported point size %s', (size) => {
    expect(percentageLineCell(size, 1.1, 0)).toBeUndefined();
  });
  it.each([0, 1, 1.50001, NaN, Infinity])('rejects unverified percentage %s', (ratio) => {
    expect(percentageLineCell(18, ratio, 0)).toBeUndefined();
  });
  it.each([-1, NaN, Infinity])('rejects invalid accumulated advance %s', (advance) => {
    expect(percentageLineCell(18, 1.1, advance)).toBeUndefined();
  });
});

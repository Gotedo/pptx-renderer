import { describe, expect, it } from 'vitest';
import { defaultParagraphBaseline } from '../../../src/renderer/FontLineCell';

describe('native default paragraph baseline', () => {
  const measured = { fontBoundingBoxAscent: 46, fontBoundingBoxDescent: 12 };
  it('uses the inspected physical line ratio independently of rounded Canvas bounds', () => {
    expect(defaultParagraphBaseline(57.6, measured, { ascent: 1972, descent: 512 })).toBeCloseTo(
      (57.6 * 1972) / 2484,
    );
    expect(defaultParagraphBaseline(88, measured, { ascent: 1854, descent: 434 })).toBeCloseTo(
      (88 * 1854) / 2288,
    );
  });
  it.each([
    undefined,
    { ascent: 0, descent: 1 },
    { ascent: 1, descent: -1 },
    { ascent: NaN, descent: 1 },
    { ascent: 1, descent: Infinity },
  ])('retains the browser fallback for unusable metadata: %j', (native) => {
    expect(defaultParagraphBaseline(57.6, measured, native)).toBeCloseTo((57.6 * 46) / 58);
  });
});

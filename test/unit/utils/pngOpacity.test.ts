import { describe, expect, it } from 'vitest';
import { multiplyPremultipliedAlpha } from '../../../src/utils/pngOpacity';

describe('native premultiplied bitmap alpha', () => {
  it('retains native byte quantization for opaque and transparent source swatches', () => {
    const pixels = new Uint8ClampedArray(
      [255, 192, 128, 64, 1, 0].flatMap((a) => [245, 130, 31, a]),
    );
    expect(multiplyPremultipliedAlpha(pixels, 0.02)).toBe(true);
    expect([...pixels]).toEqual([
      255, 153, 51, 5, 255, 128, 0, 4, 170, 85, 0, 3, 255, 255, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0,
    ]);
  });
  it('preserves full opacity and clears zero opacity', () => {
    const pixels = new Uint8ClampedArray([245, 130, 31, 128]);
    expect(multiplyPremultipliedAlpha(pixels, 1)).toBe(true);
    expect([...pixels]).toEqual([245, 130, 31, 128]);
    expect(multiplyPremultipliedAlpha(pixels, 0)).toBe(true);
    expect([...pixels]).toEqual([0, 0, 0, 0]);
  });
  it.each([NaN, Infinity, -0.01, 1.01])(
    'rejects invalid opacity %s without modifying pixels',
    (value) => {
      const pixels = new Uint8ClampedArray([245, 130, 31, 128]);
      expect(multiplyPremultipliedAlpha(pixels, value)).toBe(false);
      expect([...pixels]).toEqual([245, 130, 31, 128]);
    },
  );
  it('rejects incomplete pixels without mutation', () => {
    const pixels = new Uint8ClampedArray([245, 130, 31]);
    expect(multiplyPremultipliedAlpha(pixels, 0.5)).toBe(false);
    expect([...pixels]).toEqual([245, 130, 31]);
  });
});

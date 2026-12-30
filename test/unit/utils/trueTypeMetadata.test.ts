import { describe, expect, it } from 'vitest';
import { readTrueTypeMetadata } from '../../../src/utils/trueTypeMetadata';
import { metricFont } from '../helpers/metricFont';

describe('TrueType native text metrics', () => {
  it('reads typographic metrics when USE_TYPO_METRICS is set', () => {
    expect(readTrueTypeMetadata(metricFont({ typo: true }))).toMatchObject({
      unitsPerEm: 1000,
      ascent: 800,
      descent: -250,
      lineGap: 100,
      families: ['Metric Test'],
      weight: 400,
      italic: false,
    });
  });
  it('uses hhea metrics when the opt-in is absent', () => {
    expect(readTrueTypeMetadata(metricFont())).toMatchObject({
      ascent: 900,
      descent: -200,
      lineGap: 20,
    });
  });
  it('honors a typed-array subview instead of reading its backing buffer', () => {
    const font = metricFont({ typo: true }),
      padded = new Uint8Array(font.length + 80);
    padded.set(font, 40);
    expect(readTrueTypeMetadata(padded.subarray(40, 40 + font.length))?.ascent).toBe(800);
  });
  it('does not mutate the font', () => {
    const font = metricFont(),
      before = font.slice();
    readTrueTypeMetadata(font);
    expect(font).toEqual(before);
  });
  it.each([new Uint8Array(), new Uint8Array(12), new Uint8Array([0x4f, 0x54, 0x54, 0x4f])])(
    'rejects truncated or unsupported containers',
    (bytes) => {
      expect(readTrueTypeMetadata(bytes)).toBeUndefined();
    },
  );
  it('rejects an out-of-range table rather than reading unrelated data', () => {
    const font = metricFont();
    new DataView(font.buffer).setUint32(20, 0xffffffff);
    expect(readTrueTypeMetadata(font)).toBeUndefined();
  });
});

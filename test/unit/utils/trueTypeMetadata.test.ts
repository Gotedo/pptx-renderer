import { describe, expect, it } from 'vitest';
import { readTrueTypeMetadata } from '../../../src/utils/trueTypeMetadata';
import { metricFont } from '../helpers/metricFont';

describe('TrueType native text metrics', () => {
  it('retains Windows line metrics independently of typographic and hhea metrics', () => {
    expect(readTrueTypeMetadata(metricFont({ typo: true }))).toMatchObject({
      unitsPerEm: 1000,
      ascent: 800,
      descent: -250,
      windowsAscent: 1300,
      windowsDescent: 500,
    });
  });
  it('reads a post-table italic angle independently of normal style flags', () => {
    const font = metricFont({ underline: { position: -100, thickness: 50 } }),
      v = new DataView(font.buffer);
    for (let at = 12; at < 12 + v.getUint16(4) * 16; at += 16) {
      if (String.fromCharCode(...font.subarray(at, at + 4)) === 'post')
        v.setInt32(v.getUint32(at + 8) + 4, -11.25 * 65536);
    }
    expect(readTrueTypeMetadata(font)).toMatchObject({ italic: false, italicAngle: -11.25 });
  });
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

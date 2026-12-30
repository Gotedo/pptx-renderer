import { describe, expect, it } from 'vitest';
import { readFontUnderlineMetrics } from '../../../src/utils/fontUnderlineMetrics';
import { metricFont } from '../helpers/metricFont';

describe('OpenType underline metrics', () => {
  it.each([0x00010000, 0x4f54544f])('reads TrueType/CFF decoration metrics: %s', (version) => {
    const font = metricFont({ underline: { position: -100, thickness: 50 } });
    new DataView(font.buffer).setUint32(0, version);
    const before = font.slice();
    expect(readFontUnderlineMetrics(font)).toEqual({
      unitsPerEm: 1000,
      position: -100,
      thickness: 50,
    });
    expect(font).toEqual(before);
  });
  it('honors a typed-array subview', () => {
    const font = metricFont({ underline: { position: -100, thickness: 50 } });
    const padded = new Uint8Array(font.length + 80);
    padded.set(font, 40);
    expect(readFontUnderlineMetrics(padded.subarray(40, 40 + font.length))?.position).toBe(-100);
  });
  it('leaves missing font recommendations unknown', () => {
    expect(readFontUnderlineMetrics(metricFont())).toBeUndefined();
  });
  it.each([0, -1, 1001])('rejects unusable thickness: %s', (thickness) => {
    expect(
      readFontUnderlineMetrics(metricFont({ underline: { position: -100, thickness } })),
    ).toBeUndefined();
  });
  it.each([new Uint8Array(), new Uint8Array(12), new Uint8Array(16 * 1024 * 1024 + 1)])(
    'rejects incomplete or oversized containers',
    (bytes) => expect(readFontUnderlineMetrics(bytes)).toBeUndefined(),
  );
  it('rejects a table outside the supplied bytes', () => {
    const font = metricFont({ underline: { position: -100, thickness: 50 } });
    new DataView(font.buffer).setUint32(20, 0xffffffff);
    expect(readFontUnderlineMetrics(font)).toBeUndefined();
  });
});

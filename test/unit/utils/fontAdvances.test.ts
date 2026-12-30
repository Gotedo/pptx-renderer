import { describe, expect, it } from 'vitest';
import { roundFontAdvances } from '../../../src/utils/fontAdvances';
import { legacyKerningFont, sfntTables } from '../../fixtures/legacyKerningFont';

function directory(bytes: Uint8Array, tag: string): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16;
    if (String.fromCharCode(...bytes.slice(at, at + 4)) === tag) return at;
  }
  throw Error(tag);
}

describe('native font advances', () => {
  it('rounds horizontal advances to eighth-point cells without altering glyphs or positioning', () => {
    const source = legacyKerningFont();
    const copy = source.slice();
    const result = roundFontAdvances(source, 19);
    expect(result).not.toBe(source);
    expect(source).toEqual(copy);
    const before = sfntTables(source),
      after = sfntTables(result);
    for (const [tag, data] of before) {
      if (tag !== 'hmtx' && tag !== 'head') expect(after.get(tag), tag).toEqual(data);
    }
    const head = new DataView(before.get('head')!.buffer);
    const units = head.getUint16(18);
    const hhea = new DataView(before.get('hhea')!.buffer);
    const original = new DataView(before.get('hmtx')!.buffer);
    const rounded = new DataView(after.get('hmtx')!.buffer);
    for (let i = 0; i < hhea.getUint16(34); i++) {
      const target = Math.round((original.getUint16(i * 4) * 19 * 8) / units) / 8;
      expect(rounded.getUint16(i * 4)).toBe(Math.round((target * units) / 19));
      expect(rounded.getInt16(i * 4 + 2)).toBe(original.getInt16(i * 4 + 2));
    }
    let checksum = 0;
    const view = new DataView(result.buffer, result.byteOffset, result.byteLength);
    for (let at = 0; at < result.length; at += 4) checksum = (checksum + view.getUint32(at)) >>> 0;
    expect(checksum).toBe(0xb1b0afba);
    expect(roundFontAdvances(source, 20)).toBe(source);
    expect(roundFontAdvances(result, 19)).toBe(result);
  });

  it('accepts a bounded byte view without reading adjacent memory', () => {
    const source = legacyKerningFont(),
      storage = new Uint8Array(source.length + 15);
    storage.fill(117);
    storage.set(source, 7);
    const view = storage.subarray(7, 7 + source.length);
    const expected = roundFontAdvances(source, 19);
    expect(roundFontAdvances(view, 19)).toEqual(expected);
    expect(storage[6]).toBe(117);
    expect(storage[7 + source.length]).toBe(117);
  });

  it.each([0, -1, 0.99, 513, Number.NaN, Number.POSITIVE_INFINITY])(
    'preserves unsupported point size %s',
    (points) => {
      const source = legacyKerningFont();
      expect(roundFontAdvances(source, points)).toBe(source);
    },
  );

  it.each([
    'truncated',
    'overlap',
    'duplicate',
    'missing',
    'variable',
    'bad-units',
    'bad-count',
    'overflow',
  ])('preserves unsupported or malformed %s data', (kind) => {
    let source = legacyKerningFont();
    const v = new DataView(source.buffer);
    const metric = directory(source, 'hmtx');
    const head = v.getUint32(directory(source, 'head') + 8);
    const hhea = v.getUint32(directory(source, 'hhea') + 8);
    if (kind === 'truncated') source = source.slice(0, source.length - 1);
    if (kind === 'overlap') v.setUint32(metric + 8, head);
    if (kind === 'duplicate')
      source.set(source.slice(metric, metric + 4), directory(source, 'kern'));
    if (kind === 'missing') source[metric] = 120;
    if (kind === 'variable')
      source.set(new TextEncoder().encode('fvar'), directory(source, 'kern'));
    if (kind === 'bad-units') v.setUint16(head + 18, 0);
    if (kind === 'bad-count') v.setUint16(hhea + 34, 65535);
    if (kind === 'overflow') {
      v.setUint16(head + 18, 16384);
      v.setUint16(v.getUint32(metric + 8), 65535);
    }
    expect(roundFontAdvances(source, kind === 'overflow' ? 1 : 19)).toBe(source);
  });
});

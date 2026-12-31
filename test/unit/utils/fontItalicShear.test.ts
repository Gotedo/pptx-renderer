import { describe, expect, it } from 'vitest';
import {
  addIntrinsicItalicShear,
  addNativeBoldTransform,
} from '../../../src/utils/fontItalicShear';
import { legacyKerningFont, sfntTables } from '../../fixtures/legacyKerningFont';

function entry(bytes: Uint8Array, tag: string): number {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 12; at < 12 + v.getUint16(4) * 16; at += 16) {
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) === tag) return at;
  }
  throw Error(tag);
}
function glyphs(bytes: Uint8Array): Uint8Array[] {
  const t = sfntTables(bytes),
    head = new DataView(t.get('head')!.buffer),
    loca = new DataView(t.get('loca')!.buffer),
    data = t.get('glyf')!,
    count = new DataView(t.get('maxp')!.buffer).getUint16(4),
    long = head.getInt16(50) === 1;
  const at = (i: number) => (long ? loca.getUint32(i * 4) : loca.getUint16(i * 2) * 2);
  return Array.from({ length: count }, (_, i) => data.slice(at(i), at(i + 1)));
}
function compositeFont(cycle = false): Uint8Array {
  const bytes = legacyKerningFont('valid'),
    v = new DataView(bytes.buffer);
  const base = v.getUint32(entry(bytes, 'glyf') + 8) + 52;
  v.setInt16(base, -1);
  v.setUint16(base + 10, 0x83);
  v.setUint16(base + 12, cycle ? 2 : 1);
  v.setInt16(base + 14, 5);
  v.setInt16(base + 16, 7);
  [0x4000, 0, 0, 0x4000].forEach((n, i) => v.setInt16(base + 18 + i * 2, n));
  return bytes;
}

describe('intrinsic italic shear', () => {
  it('preserves glyph programs and advances through the native bold vertical transform', () => {
    const source = legacyKerningFont('valid'),
      before = source.slice();
    const result = addNativeBoldTransform(source, 18),
      original = glyphs(source),
      transformed = glyphs(result);
    expect(result).not.toBe(source);
    expect(source).toEqual(before);
    expect(transformed).toHaveLength(original.length * 2);
    for (let i = 0; i < original.length; i++) {
      expect(transformed[i + original.length]).toEqual(original[i]);
      if (!original[i].length) continue;
      const v = new DataView(transformed[i].buffer);
      expect(v.getInt16(16)).toBe(13);
      expect([18, 20, 22, 24].map((at) => v.getInt16(at))).toEqual([16384, 0, 0, 16063]);
    }
    const a = sfntTables(source),
      b = sfntTables(result);
    for (const tag of ['cmap', 'kern', 'GPOS', 'GSUB', 'name', 'OS/2'])
      expect(b.get(tag), tag).toEqual(a.get(tag));
    for (const tag of ['head', 'hhea']) {
      const old = new DataView(a.get(tag)!.buffer),
        next = new DataView(b.get(tag)!.buffer);
      expect(next.getUint16(tag === 'head' ? 44 : 4)).toBe(old.getUint16(tag === 'head' ? 44 : 4));
    }
    expect(new DataView(b.get('hmtx')!.buffer).getUint16(4)).toBe(600);
  });

  it.each([0, -1, NaN, Infinity, 513])(
    'retains the original bold font for invalid size %s',
    (points) => {
      const src = legacyKerningFont();
      expect(addNativeBoldTransform(src, points)).toBe(src);
    },
  );
  it('applies the native 87/256 shear through metric-owning composites while retaining original glyph programs', () => {
    const source = legacyKerningFont('valid'),
      copy = source.slice(),
      original = glyphs(source);
    const result = addIntrinsicItalicShear(source),
      transformed = glyphs(result);
    expect(result).not.toBe(source);
    expect(source).toEqual(copy);
    expect(transformed).toHaveLength(original.length * 2);
    for (let i = 0; i < original.length; i++) {
      expect(transformed[i + original.length]).toEqual(original[i]);
      if (!original[i].length) {
        expect(transformed[i]).toHaveLength(0);
        continue;
      }
      const v = new DataView(transformed[i].buffer);
      expect(v.getInt16(0)).toBe(-1);
      expect(v.getUint16(10)).toBe(0x283);
      expect(v.getUint16(12)).toBe(i + original.length);
      expect([18, 20, 22, 24].map((at) => v.getInt16(at))).toEqual([16384, 0, 5568, 16384]);
    }
    const before = sfntTables(source),
      after = sfntTables(result);
    for (const tag of ['cmap', 'kern', 'GPOS', 'GSUB', 'name', 'OS/2']) {
      if (tag !== 'OS/2') expect(after.get(tag), tag).toEqual(before.get(tag));
    }
    const h = new DataView(after.get('hmtx')!.buffer),
      old = new DataView(before.get('hmtx')!.buffer);
    for (let i = 0; i < 8; i++) {
      expect(h.getUint16(i * 4)).toBe(600);
      expect(h.getInt16(i * 4 + 2)).toBe(50);
    }
    expect(old.getUint16(0)).toBe(600);
    let checksum = 0;
    const v = new DataView(result.buffer);
    for (let i = 0; i < result.length; i += 4) checksum = (checksum + v.getUint32(i)) >>> 0;
    expect(checksum).toBe(0xb1b0afba);
    expect(new DataView(after.get('head')!.buffer).getInt16(50)).toBe(1);
    expect(new DataView(after.get('post')!.buffer).getUint32(0)).toBe(0x30000);
  });
  it('remaps nested components to untransformed originals so that their shear is applied exactly once', () => {
    const source = compositeFont(),
      original = glyphs(source),
      result = glyphs(addIntrinsicItalicShear(source));
    expect(result).toHaveLength(8);
    expect(new DataView(result[2].buffer).getUint16(12)).toBe(6);
    const duplicate = result[6].slice();
    new DataView(duplicate.buffer).setUint16(12, 1);
    expect(duplicate).toEqual(original[2]);
    expect(new DataView(result[6].buffer).getUint16(12)).toBe(5);
  });
  it('respects bounded source views and leaves adjacent bytes untouched', () => {
    const src = legacyKerningFont(),
      storage = new Uint8Array(src.length + 13);
    storage.fill(121);
    storage.set(src, 7);
    expect(addIntrinsicItalicShear(storage.subarray(7, 7 + src.length))).toEqual(
      addIntrinsicItalicShear(src),
    );
    expect(storage[6]).toBe(121);
    expect(storage[7 + src.length]).toBe(121);
  });
  it('retains cyclic composites without creating a derived font', () => {
    const src = compositeFont(true);
    expect(addIntrinsicItalicShear(src)).toBe(src);
  });
  it.each([
    'truncated',
    'overlap',
    'duplicate',
    'variable',
    'vertical',
    'invalid-loca',
    'oversized',
    'composite-truncated',
  ])('preserves unsupported or malformed %s fonts', (kind) => {
    let src = legacyKerningFont();
    const v = new DataView(src.buffer);
    const head = v.getUint32(entry(src, 'head') + 8),
      loca = v.getUint32(entry(src, 'loca') + 8);
    if (kind === 'truncated') src = src.slice(0, src.length - 1);
    if (kind === 'overlap') v.setUint32(entry(src, 'glyf') + 8, head);
    if (kind === 'duplicate')
      src.set(src.slice(entry(src, 'head'), entry(src, 'head') + 4), entry(src, 'kern'));
    if (kind === 'variable' || kind === 'vertical')
      src.set(new TextEncoder().encode(kind === 'variable' ? 'fvar' : 'vmtx'), entry(src, 'kern'));
    if (kind === 'invalid-loca') v.setUint16(loca + 2, 65535);
    if (kind === 'oversized') v.setUint16(v.getUint32(entry(src, 'maxp') + 8) + 4, 40000);
    if (kind === 'composite-truncated') {
      src = compositeFont();
      const d = new DataView(src.buffer);
      d.setUint16(d.getUint32(entry(src, 'glyf') + 8) + 52 + 10, 0x1a3);
    }
    expect(addIntrinsicItalicShear(src)).toBe(src);
  });
});

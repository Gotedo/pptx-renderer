import { describe, expect, it } from 'vitest';
import { prepareLegacyKerning } from '../../../src/utils/legacyKerning';
import { legacyKerningFont, sfntTables } from '../../fixtures/legacyKerningFont';

describe('legacy kerning interoperability', () => {
  it('encodes the original horizontal pairs in an otherwise empty GPOS table', () => {
    const source = legacyKerningFont();
    const original = source.slice();
    const prepared = prepareLegacyKerning(source);
    expect(prepared).not.toBe(source);
    expect(source).toEqual(original);
    const before = sfntTables(source),
      after = sfntTables(prepared);
    for (const [tag, data] of before) {
      if (tag === 'GPOS' || tag === 'head') continue;
      expect(after.get(tag), tag).toEqual(data);
    }
    const g = new DataView(after.get('GPOS')!.buffer);
    expect(g.getUint32(0)).toBe(0x10000);
    const feature = g.getUint16(6);
    expect(g.getUint16(feature)).toBe(1);
    expect(String.fromCharCode(...after.get('GPOS')!.slice(feature + 2, feature + 6))).toBe('kern');
    const list = g.getUint16(8),
      lookup = list + g.getUint16(list + 2);
    expect(g.getUint16(lookup)).toBe(2);
    const pair = lookup + g.getUint16(lookup + 6);
    expect(g.getUint16(pair)).toBe(1);
    expect(g.getUint16(pair + 4)).toBe(4); // xAdvance only
    const pairSet = pair + g.getUint16(pair + 10);
    expect(g.getUint16(pairSet)).toBe(1);
    expect(g.getUint16(pairSet + 2)).toBe(2);
    expect(g.getInt16(pairSet + 4)).toBe(-200);
    const h = new DataView(prepared.buffer, prepared.byteOffset, prepared.byteLength);
    let checksum = 0;
    for (let i = 0; i < prepared.length; i += 4) checksum = (checksum + h.getUint32(i)) >>> 0;
    expect(checksum).toBe(0xb1b0afba);
    expect(prepareLegacyKerning(prepared)).toBe(prepared);
  });
  it.each([
    'valid',
    'conflicting-pair',
    'populated',
    'no-kern',
    'vertical',
    'cross-stream',
    'unsupported',
    'truncated',
    'duplicate',
  ] as const)('preserves %s input', (mode) => {
    const bytes = legacyKerningFont(mode);
    expect(prepareLegacyKerning(bytes)).toBe(bytes);
  });
});

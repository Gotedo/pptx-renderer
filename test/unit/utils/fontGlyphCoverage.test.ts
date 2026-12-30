import { describe, expect, it } from 'vitest';
import { readFontGlyphCoverage } from '../../../src/utils/fontGlyphCoverage';
import {
  coverageCmap,
  coverageFont,
  coverageFormat4,
  coverageFormat12,
} from '../../fixtures/fontCoverageFont';

const font4 = (array = false) =>
  coverageFont(coverageCmap([{ platform: 3, encoding: 1, data: coverageFormat4(array) }]));
const font12 = (
  groups = [
    [65, 66, 1],
    [0x1d15d, 0x1d15d, 3],
  ],
) => coverageFont(coverageCmap([{ platform: 3, encoding: 10, data: coverageFormat12(groups) }]));
describe('bounded OpenType Unicode glyph coverage', () => {
  it('reads format 4 delta segments including the missing-glyph sentinel', () => {
    const has = readFontGlyphCoverage(font4())!;
    expect([64, 65, 66, 67, 0x215b, 0xffff].map(has)).toEqual([
      false,
      true,
      true,
      false,
      true,
      false,
    ]);
  });
  it('reads range offsets relative to their own word and applies delta only to nonzero glyphs', () => {
    const has = readFontGlyphCoverage(font4(true))!;
    expect([65, 66, 67].map(has)).toEqual([true, false, true]);
  });
  it('reads full-Unicode format 12 and excludes unmapped gaps', () => {
    const has = readFontGlyphCoverage(font12())!;
    expect([64, 65, 66, 67, 0x1d15d, 0x1d15e].map(has)).toEqual([
      false,
      true,
      true,
      false,
      true,
      false,
    ]);
  });
  it('selects one full-Unicode subtable instead of unioning contradictory maps', () => {
    const has = readFontGlyphCoverage(
      coverageFont(
        coverageCmap([
          { platform: 3, encoding: 1, data: coverageFormat4() },
          { platform: 0, encoding: 4, data: coverageFormat12([[65, 65, 1]]) },
        ]),
      ),
    )!;
    expect(has(65)).toBe(true);
    expect(has(0x215b)).toBe(false);
  });
  it('does not treat symbol or legacy encoding maps as Unicode', () => {
    for (const [platform, encoding] of [
      [3, 0],
      [1, 0],
      [3, 2],
    ]) {
      expect(
        readFontGlyphCoverage(
          coverageFont(coverageCmap([{ platform, encoding, data: coverageFormat4() }])),
        ),
      ).toBeUndefined();
    }
  });
  it.each([
    [[66, 65, 1]],
    [
      [65, 66, 1],
      [66, 67, 2],
    ],
    [[0x110000, 0x110000, 1]],
    [[65, 68, 2]],
  ])('rejects invalid or out-of-font groups: %j', (...groups) => {
    expect(readFontGlyphCoverage(font12(groups as number[][]))).toBeUndefined();
  });
  it('rejects invalid scalar values without inventing missing glyphs', () => {
    const has = readFontGlyphCoverage(font12())!;
    for (const cp of [-1, NaN, Infinity, 1.5, 0xd800, 0x110000]) expect(has(cp)).toBeUndefined();
  });
  it('owns its selected map and leaves caller bytes unchanged', () => {
    const bytes = font4(),
      before = bytes.slice(),
      has = readFontGlyphCoverage(bytes)!;
    expect(bytes).toEqual(before);
    bytes.fill(0);
    expect(has(65)).toBe(true);
    expect(has(0x215b)).toBe(true);
  });
  it('preserves unknown and truncated containers', () => {
    const bytes = font4();
    for (const input of [
      new Uint8Array(),
      bytes.subarray(0, 10),
      bytes.subarray(0, bytes.length - 90),
    ])
      expect(readFontGlyphCoverage(input)).toBeUndefined();
    new DataView(bytes.buffer).setUint32(0, 0x74746366);
    expect(readFontGlyphCoverage(bytes)).toBeUndefined();
  });
  it('rejects invalid format 4 range offsets', () => {
    const data = coverageFormat4(true);
    new DataView(data.buffer).setUint16(34, 0xfffe);
    expect(
      readFontGlyphCoverage(coverageFont(coverageCmap([{ platform: 3, encoding: 1, data }]))),
    ).toBeUndefined();
  });
});

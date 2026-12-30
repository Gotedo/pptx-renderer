import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useConfiguredFonts } from '../../../src/renderer/ConfiguredFontLoader';
import { legacyKerningFont, sfntTables } from '../../fixtures/legacyKerningFont';

function mocks(failVariant = false) {
  const fonts = { add: vi.fn(), delete: vi.fn() };
  class Face {
    constructor(
      readonly family: string,
      readonly source: Uint8Array | string,
      readonly descriptors: FontFaceDescriptors = {},
    ) {}
    async load() {
      if (failVariant && this.family.startsWith('__pptxAdvance')) throw Error('failed');
      return this;
    }
  }
  vi.stubGlobal('FontFace', Face);
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  return fonts;
}
beforeEach(() => vi.restoreAllMocks());

describe('configured native advance faces', () => {
  it('retains kerning and owns one reusable variant for the selected face and size', async () => {
    const fonts = mocks();
    const source = legacyKerningFont(),
      copy = source.slice();
    const config = [{ family: 'Own fixture', source }];
    const a = useConfiguredFonts(config),
      b = useConfiguredFonts(config);
    await a.ready;
    const variant = a.advanceFont('Own fixture', 19, false, false)!;
    expect(variant.family).toMatch(/^__pptxAdvance/);
    await variant.ready;
    expect(b.advanceFont('own FIXTURE', 19, false, false)).toBe(variant);
    const prepared = fonts.add.mock.calls[1][0].source as Uint8Array;
    const tables = sfntTables(prepared),
      before = sfntTables(copy);
    expect(tables.get('glyf')).toEqual(before.get('glyf'));
    expect(tables.get('hmtx')).not.toEqual(before.get('hmtx'));
    expect(new DataView(tables.get('GPOS')!.buffer).getUint16(6)).toBeGreaterThan(0);
    expect(source).toEqual(copy);
    expect(fonts.add).toHaveBeenCalledTimes(2);
    a.dispose();
    expect(fonts.delete).not.toHaveBeenCalled();
    expect(a.advanceFont('Own fixture', 19, false, false)).toBeUndefined();
    expect(b.advanceFont('Own fixture', 19, false, false)).toBe(variant);
    b.dispose();
    expect(fonts.delete).toHaveBeenCalledTimes(2);
    b.dispose();
    expect(fonts.delete).toHaveBeenCalledTimes(2);
  });
  it('keeps weights, styles and independent registrations separate', async () => {
    const fonts = mocks();
    const config = [
      { family: 'Own fixture', source: legacyKerningFont(), descriptors: { weight: '400' } },
      {
        family: 'Own fixture',
        source: legacyKerningFont(),
        descriptors: { weight: '700', style: 'italic' },
      },
    ];
    const a = useConfiguredFonts(config),
      b = useConfiguredFonts([...config]);
    await Promise.all([a.ready, b.ready]);
    const regular = a.advanceFont('Own fixture', 19, false, false)!;
    const italic = a.advanceFont('Own fixture', 19, true, true)!;
    const separate = b.advanceFont('Own fixture', 19, false, false)!;
    expect(new Set([regular.family, italic.family, separate.family]).size).toBe(3);
    expect(fonts.add.mock.calls[5][0].descriptors).toEqual({ weight: '700', style: 'italic' });
    a.dispose();
    expect(b.advanceFont('Own fixture', 19, false, false)).toBe(separate);
    b.dispose();
  });
  it('does not invent advances for absent bytes, unchanged widths, or unknown faces', async () => {
    mocks();
    const use = useConfiguredFonts([
      { family: 'Own fixture', source: legacyKerningFont() },
      { family: 'CSS face', source: 'local(Arial)' },
    ]);
    await use.ready;
    expect(use.advanceFont('Own fixture', 20, false, false)).toBeUndefined();
    expect(use.advanceFont('CSS face', 19, false, false)).toBeUndefined();
    expect(use.advanceFont('Unknown', 19, false, false)).toBeUndefined();
    use.dispose();
  });
  it('retains the original face if the derived font fails to load', async () => {
    const fonts = mocks(true),
      use = useConfiguredFonts([{ family: 'Own fixture', source: legacyKerningFont() }]);
    await use.ready;
    const variant = use.advanceFont('Own fixture', 19, false, false)!;
    await variant.ready;
    expect(use.advanceFont('Own fixture', 19, false, false)).toBeUndefined();
    expect(use.faceMetrics('Own fixture', false, false)).toBeDefined();
    expect(fonts.delete).toHaveBeenCalledTimes(1);
    use.dispose();
    expect(fonts.delete).toHaveBeenCalledTimes(2);
  });
  it('bounds derived registrations even when the caller requests many sizes', async () => {
    const fonts = mocks(),
      use = useConfiguredFonts([{ family: 'Own fixture', source: legacyKerningFont() }]);
    await use.ready;
    for (let i = 0; i < 1000; i++) use.advanceFont('Own fixture', 19 + i / 10000, false, false);
    expect(fonts.add.mock.calls.length).toBeLessThanOrEqual(129);
    use.dispose();
    expect(fonts.delete).toHaveBeenCalledTimes(fonts.add.mock.calls.length);
  });
});

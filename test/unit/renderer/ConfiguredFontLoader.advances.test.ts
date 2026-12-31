import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useConfiguredFonts } from '../../../src/renderer/ConfiguredFontLoader';
import { legacyKerningFont, sfntTables } from '../../fixtures/legacyKerningFont';

function mocks(failVariant = false) {
  const fonts = { add: vi.fn(), delete: vi.fn() };
  class Face {
    status = 'unloaded';
    constructor(
      readonly family: string,
      readonly source: Uint8Array | string,
      readonly descriptors: FontFaceDescriptors = {},
    ) {}
    async load() {
      if (failVariant && this.family.startsWith('__pptxAdvance')) throw Error('failed');
      this.status = 'loaded';
      return this;
    }
  }
  vi.stubGlobal('FontFace', Face);
  Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
  return fonts;
}
beforeEach(() => vi.restoreAllMocks());

describe('configured native advance faces', () => {
  it('owns a separate live native-bold face without changing regular advances or real bold', async () => {
    const fonts = mocks();
    const use = useConfiguredFonts([
      { family: 'Light fixture', source: legacyKerningFont() },
      { family: 'Real bold', source: legacyKerningFont(), descriptors: { weight: '700' } },
    ]);
    await use.ready;
    const regular = use.advanceFont('Light fixture', 19, true, false)!;
    const bold = use.advanceFont('Light fixture', 19, true, false, true)!;
    expect(bold).not.toBe(regular);
    await bold.ready;
    expect(bold.nativeSyntheticBold).toBe(true);
    expect(use.advanceFont('Light fixture', 19, true, false, true)).toBe(bold);
    expect(regular.nativeSyntheticBold).toBe(false);
    const real = use.advanceFont('Real bold', 19, true, false, true)!;
    await real.ready;
    expect(real.nativeSyntheticBold).toBe(false);
    const transformed = fonts.add.mock.calls.find(([face]) => face.family === bold.family)![0];
    expect(new DataView(sfntTables(transformed.source).get('maxp')!.buffer).getUint16(4)).toBe(8);
    use.dispose();
    expect(bold.nativeSyntheticBold).toBe(false);
    expect(fonts.delete).toHaveBeenCalledTimes(5);
  });

  it('never reports failed native-bold data as ready for paint', async () => {
    mocks(true);
    const use = useConfiguredFonts([{ family: 'Light fixture', source: legacyKerningFont() }]);
    await use.ready;
    const bold = use.advanceFont('Light fixture', 19, true, false, true)!;
    await bold.ready;
    expect(bold.nativeSyntheticBold).toBe(false);
    expect(use.advanceFont('Light fixture', 19, true, false, true)).toBeUndefined();
    use.dispose();
  });
  it.each(['head', 'post'])(
    'keeps additional italic for an intrinsic-italic normal face separate from its regular variant (%s)',
    async (indicator) => {
      const fonts = mocks();
      const source = legacyKerningFont();
      const tables = sfntTables(source);
      // The owned rectangular font carries the same intrinsic-italic metadata
      // combination as a standalone italic family registered with normal style.
      const input = new DataView(source.buffer);
      for (let at = 12; at < 12 + input.getUint16(4) * 16; at += 16) {
        if (
          indicator === 'head' &&
          String.fromCharCode(...source.subarray(at, at + 4)) === 'head'
        ) {
          input.setUint16(input.getUint32(at + 8) + 44, 2);
        }
        if (
          indicator === 'post' &&
          String.fromCharCode(...source.subarray(at, at + 4)) === 'post'
        ) {
          input.setInt32(input.getUint32(at + 8) + 4, -11.25 * 65536);
        }
      }
      const before = source.slice();
      const use = useConfiguredFonts([{ family: 'Intrinsic', source }]);
      await use.ready;
      const italic = use.advanceFont('Intrinsic', 20, false, true)!;
      expect(italic).toBeDefined();
      await italic.ready;
      expect(use.advanceFont('Intrinsic', 20, false, false)).toBeUndefined();
      expect(use.advanceFont('Intrinsic', 20, false, true)).toBe(italic);
      const derived = sfntTables(fonts.add.mock.calls[1][0].source);
      expect(new DataView(derived.get('maxp')!.buffer).getUint16(4)).toBe(8);
      expect(derived.get('cmap')).toEqual(tables.get('cmap'));
      expect(fonts.add.mock.calls[1][0].descriptors.style).toBe('italic');
      const regular = use.advanceFont('Intrinsic', 19, false, false)!;
      const italic19 = use.advanceFont('Intrinsic', 19, false, true)!;
      expect(regular.family).not.toBe(italic19.family);
      expect(source).toEqual(before);
      use.dispose();
      expect(fonts.delete).toHaveBeenCalledTimes(4);
    },
  );
  it('preserves explicitly registered italic faces and regular faces without intrinsic italic metadata', async () => {
    const fonts = mocks(),
      source = legacyKerningFont();
    const use = useConfiguredFonts([
      { family: 'Actual italic', source, descriptors: { style: 'italic' } },
      { family: 'Regular only', source },
    ]);
    await use.ready;
    expect(use.advanceFont('Actual italic', 20, false, true)).toBeUndefined();
    expect(use.advanceFont('Regular only', 20, false, true)).toBeUndefined();
    expect(fonts.add).toHaveBeenCalledTimes(2);
    use.dispose();
  });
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

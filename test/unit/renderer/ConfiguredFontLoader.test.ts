import { beforeEach, describe, expect, it, vi } from 'vitest';
import { legacyKerningFont, sfntTables } from '../../fixtures/legacyKerningFont';
import { metricFont } from '../helpers/metricFont';
import { coverageFont } from '../../fixtures/fontCoverageFont';
import {
  type FontFaceConfig,
  useConfiguredFonts,
} from '../../../src/renderer/ConfiguredFontLoader';

function installFontMocks(
  load: () => Promise<FontFace> = async function () {
    return this as unknown as FontFace;
  },
  metricDescriptors = true,
): { add: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> } {
  const fontSet = { add: vi.fn(), delete: vi.fn() };
  class MockFontFace {
    constructor(
      readonly family: string,
      readonly source: string | BufferSource,
      readonly descriptors: FontFaceDescriptors,
    ) {}

    load = load;
    get ascentOverride() {
      return metricDescriptors ? (this.descriptors?.ascentOverride ?? 'normal') : 'normal';
    }
    get descentOverride() {
      return metricDescriptors ? (this.descriptors?.descentOverride ?? 'normal') : 'normal';
    }
    get lineGapOverride() {
      return metricDescriptors ? (this.descriptors?.lineGapOverride ?? 'normal') : 'normal';
    }
  }
  vi.stubGlobal('FontFace', MockFontFace);
  Object.defineProperty(document, 'fonts', { configurable: true, value: fontSet });
  return fontSet;
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('ConfiguredFontLoader', () => {
  it('keeps physical line metrics separate from Windows clipping and excludes variable faces', async () => {
    installFontMocks();
    const use = useConfiguredFonts([
      { family: 'Physical Hhea', source: metricFont() },
      { family: 'Physical Typo', source: metricFont({ typo: true }) },
      { family: 'Variable Metrics', source: metricFont({ variable: true }) },
      { family: 'Uninspected', source: 'local(Arial)' },
      { family: 'Partial Override', source: metricFont(), descriptors: { ascentOverride: '130%' } },
    ]);
    await use.ready;
    const hhea = use.faceMetrics('Physical Hhea', false, false)?.lineMetrics;
    expect(hhea).toEqual({ unitsPerEm: 1000, ascent: 900, descent: 200 });
    expect(use.faceMetrics('Physical Typo', false, false)?.lineMetrics).toEqual({
      unitsPerEm: 1000,
      ascent: 800,
      descent: 250,
    });
    hhea!.ascent = 1;
    expect(use.faceMetrics('Physical Hhea', false, false)?.lineMetrics?.ascent).toBe(900);
    expect(use.faceMetrics('Variable Metrics', false, false)?.lineMetrics).toBeUndefined();
    expect(use.faceMetrics('Uninspected', false, false)?.lineMetrics).toBeUndefined();
    expect(use.faceMetrics('Partial Override', false, false)?.lineMetrics).toBeUndefined();
    expect(use.faceMetrics('Physical Hhea', false, true)?.syntheticItalic).toBe(true);
    expect(use.faceMetrics('Uninspected', false, true)?.syntheticItalic).toBeUndefined();
    use.dispose();
    expect(use.faceMetrics('Physical Hhea', false, false)).toBeUndefined();
  });
  it('keeps original Windows line metrics scoped to the selected live face', async () => {
    installFontMocks();
    const use = useConfiguredFonts([
      { family: 'Own Windows Metrics', source: metricFont({ typo: true }) },
      { family: 'CSS Windows Metrics', source: 'local(Arial)' },
    ]);
    await use.ready;
    const metrics = use.faceMetrics('Own Windows Metrics', false, false)?.windowsLineMetrics;
    expect(metrics).toEqual({ unitsPerEm: 1000, ascent: 1300, descent: 500 });
    metrics!.ascent = 1;
    expect(use.faceMetrics('Own Windows Metrics', false, false)?.windowsLineMetrics?.ascent).toBe(
      1300,
    );
    expect(
      use.faceMetrics('CSS Windows Metrics', false, false)?.windowsLineMetrics,
    ).toBeUndefined();
    use.dispose();
    expect(use.faceMetrics('Own Windows Metrics', false, false)).toBeUndefined();
  });
  it('exposes glyph coverage only for live inspected byte faces and selected styles', async () => {
    installFontMocks();
    const config = [
      { family: 'Coverage', source: coverageFont(), descriptors: { weight: '400' } },
      { family: 'Coverage', source: coverageFont(undefined, true), descriptors: { weight: '700' } },
      { family: 'Unknown', source: 'local(Arial)' },
    ];
    const use = useConfiguredFonts(config),
      shared = useConfiguredFonts(config);
    await use.ready;
    expect(use.faceMetrics('Coverage', false, false)?.hasGlyph?.(65)).toBe(true);
    expect(use.faceMetrics('Coverage', false, false)?.hasGlyph?.(0x215b)).toBe(false);
    expect(use.faceMetrics('Coverage', true, false)?.hasGlyph?.(0x215b)).toBe(true);
    expect(use.faceMetrics('Unknown', false, false)?.hasGlyph).toBeUndefined();
    use.dispose();
    expect(use.faceMetrics('Coverage', false, false)).toBeUndefined();
    expect(shared.faceMetrics('Coverage', false, false)?.hasGlyph?.(65)).toBe(true);
    shared.dispose();
    expect(shared.faceMetrics('Coverage', false, false)).toBeUndefined();
  });
  it('reports synthesized bold only when the selected configured face lacks a bold weight', async () => {
    installFontMocks();
    const use = useConfiguredFonts([
      { family: 'Light Face', source: metricFont(), descriptors: { weight: '400' } },
      { family: 'Real Bold', source: 'local(Arial)', descriptors: { weight: '700' } },
      { family: 'Variable Face', source: 'local(Arial)', descriptors: { weight: '100 900' } },
      { family: 'Unknown Weight', source: 'local(Arial)', descriptors: { weight: '400' } },
    ]);
    await use.ready;
    expect(use.faceMetrics('Light Face', true, false)?.syntheticBold).toBe(true);
    expect(use.faceMetrics('Light Face', false, false)?.syntheticBold).toBe(false);
    expect(use.faceMetrics('Real Bold', true, false)?.syntheticBold).toBe(false);
    expect(use.faceMetrics('Variable Face', true, false)?.syntheticBold).toBe(false);
    expect(use.faceMetrics('Unknown Weight', true, false)?.syntheticBold).toBeUndefined();
    expect(use.faceMetrics('Unconfigured Face', true, false)).toBeUndefined();
    use.dispose();
    expect(use.faceMetrics('Light Face', true, false)).toBeUndefined();
  });

  it('retains original byte-font decoration metrics by selected weight and style', async () => {
    installFontMocks();
    const source = metricFont({ underline: { position: -100, thickness: 50 } });
    const use = useConfiguredFonts([
      { family: 'Own Metrics', source, descriptors: { weight: '400' } },
      {
        family: 'Own Metrics',
        source: metricFont({ underline: { position: -120, thickness: 90 } }),
        descriptors: { weight: '700', style: 'italic' },
      },
      { family: 'URL Face', source: 'url(/font.ttf)' },
    ]);
    await use.ready;
    expect(use.faceMetrics(' "own metrics" ', false, false)?.underline).toEqual({
      unitsPerEm: 1000,
      position: -100,
      thickness: 50,
    });
    expect(use.faceMetrics('Own Metrics', true, true)?.underline?.thickness).toBe(90);
    expect(use.faceMetrics('URL Face', false, false)?.underline).toBeUndefined();
    const unrelated = useConfiguredFonts([{ family: 'Own Metrics', source: 'local(Arial)' }]);
    await unrelated.ready;
    expect(unrelated.faceMetrics('Own Metrics', false, false)?.underline).toBeUndefined();
    use.dispose();
    unrelated.dispose();
  });

  it('removes failed metrics and preserves metrics only for live shared registrations', async () => {
    installFontMocks();
    const config = [
      {
        family: 'Own Metrics',
        source: metricFont({ underline: { position: -100, thickness: 50 } }),
      },
    ];
    const a = useConfiguredFonts(config),
      b = useConfiguredFonts(config);
    await a.ready;
    a.dispose();
    expect(a.faceMetrics('Own Metrics', true, false)).toBeUndefined();
    expect(b.faceMetrics('Own Metrics', true, false)?.syntheticBold).toBe(true);
    b.dispose();
    installFontMocks(async () => {
      throw Error('unavailable');
    });
    const failed = useConfiguredFonts(config);
    await failed.ready;
    expect(failed.faceMetrics('Own Metrics', true, false)).toBeUndefined();
    failed.dispose();
  });
  it.each(['view', 'buffer'])(
    'passes compatible kerning to FontFace for %s inputs',
    async (kind) => {
      const fonts = installFontMocks();
      const bytes = legacyKerningFont();
      const use = useConfiguredFonts([
        { family: 'Own fixture', source: kind === 'view' ? bytes : (bytes.buffer as ArrayBuffer) },
      ]);
      await use.ready;
      const source = fonts.add.mock.calls[0][0].source as Uint8Array;
      const gpos = sfntTables(source).get('GPOS')!;
      const v = new DataView(gpos.buffer);
      expect(v.getUint16(v.getUint16(6))).toBe(1);
      use.dispose();
      expect(fonts.delete).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the fallback unit when the runtime ignores metric descriptors', () => {
    installFontMocks(undefined, false);
    const use = useConfiguredFonts([
      {
        family: 'Ignored Metrics',
        source: 'local(Arial)',
        descriptors: {
          ascentOverride: '100%',
          descentOverride: '20%',
          lineGapOverride: '0%',
        },
      },
    ]);
    expect(use.lineHeightUnit('Ignored Metrics', false, false)).toBeUndefined();
    use.dispose();
  });

  it('derives a line unit only from complete explicit percentage metrics', () => {
    installFontMocks();
    const use = useConfiguredFonts([
      {
        family: 'Metric Face',
        source: 'local(Arial)',
        descriptors: {
          ascentOverride: '102.5%',
          descentOverride: '17.5%',
          lineGapOverride: '0%',
        },
      },
      { family: 'Partial Face', source: 'local(Arial)', descriptors: { ascentOverride: '100%' } },
      { family: 'Normal Face', source: 'local(Arial)' },
    ]);
    expect(use.lineHeightUnit('metric face', false, false)).toBe(1.2);
    expect(use.lineHeightUnit('Partial Face', false, false)).toBeUndefined();
    expect(use.lineHeightUnit('Normal Face', false, false)).toBeUndefined();
    expect(use.lineHeightUnit('Unconfigured Face', false, false)).toBeUndefined();
    use.dispose();
  });

  it('selects metric faces by family, weight and style without borrowing another configuration', () => {
    installFontMocks();
    const use = useConfiguredFonts([
      {
        family: 'Metric Face',
        source: 'local(Arial)',
        descriptors: {
          weight: '400',
          ascentOverride: '100%',
          descentOverride: '20%',
          lineGapOverride: '0%',
        },
      },
      {
        family: 'Metric Face',
        source: 'local(Arial)',
        descriptors: {
          weight: '700',
          ascentOverride: '110%',
          descentOverride: '30%',
          lineGapOverride: '0%',
        },
      },
      {
        family: 'Metric Face',
        source: 'local(Arial)',
        descriptors: {
          style: 'italic',
          ascentOverride: '100%',
          descentOverride: '30%',
          lineGapOverride: '0%',
        },
      },
    ]);
    const unrelated = useConfiguredFonts([{ family: 'Metric Face', source: 'local(Arial)' }]);
    expect(use.lineHeightUnit('Metric Face', false, false)).toBe(1.2);
    expect(use.lineHeightUnit('Metric Face', true, false)).toBe(1.4);
    expect(use.lineHeightUnit('Metric Face', false, true)).toBe(1.3);
    expect(unrelated.lineHeightUnit('Metric Face', false, false)).toBeUndefined();
    use.dispose();
    unrelated.dispose();
  });

  it('removes failed or disposed metrics while another render keeps shared metrics alive', async () => {
    installFontMocks();
    const config: readonly FontFaceConfig[] = [
      {
        family: 'Metric Face',
        source: 'local(Arial)',
        descriptors: { ascentOverride: '100%', descentOverride: '20%', lineGapOverride: '0%' },
      },
    ];
    const first = useConfiguredFonts(config);
    const second = useConfiguredFonts(config);
    first.dispose();
    expect(first.lineHeightUnit('Metric Face', false, false)).toBeUndefined();
    expect(second.lineHeightUnit('Metric Face', false, false)).toBe(1.2);
    second.dispose();
    installFontMocks(async () => {
      throw new Error('font unavailable');
    });
    const failed = useConfiguredFonts(config);
    expect(failed.lineHeightUnit('Metric Face', false, false)).toBe(1.2);
    await failed.ready;
    expect(failed.lineHeightUnit('Metric Face', false, false)).toBeUndefined();
    failed.dispose();
  });

  it('registers host-provided regular and bold faces with their requested family', async () => {
    const fonts = installFontMocks();
    const regular = new Uint8Array([0, 1, 2, 3]);
    const bold = new ArrayBuffer(4);
    const config: readonly FontFaceConfig[] = [
      { family: '微软雅黑', source: regular, descriptors: { weight: '400' } },
      { family: '微软雅黑', source: bold, descriptors: { weight: '700' } },
    ];

    const use = useConfiguredFonts(config);
    await expect(use.ready).resolves.toBeUndefined();

    expect(fonts.add).toHaveBeenCalledTimes(2);
    expect(fonts.add.mock.calls[0][0]).toMatchObject({
      family: '微软雅黑',
      source: regular,
      descriptors: { weight: '400' },
    });
    expect(fonts.add.mock.calls[1][0]).toMatchObject({
      family: '微软雅黑',
      source: bold,
      descriptors: { weight: '700' },
    });
  });

  it('shares registrations for the same configuration until the last render disposes them', async () => {
    const fonts = installFontMocks();
    const config: readonly FontFaceConfig[] = [
      { family: 'Deck Sans', source: 'local("Arial")', descriptors: { weight: '400' } },
    ];

    const first = useConfiguredFonts(config);
    const second = useConfiguredFonts(config);
    await Promise.all([first.ready, second.ready]);

    expect(fonts.add).toHaveBeenCalledOnce();
    first.dispose();
    await Promise.resolve();
    expect(fonts.delete).not.toHaveBeenCalled();
    second.dispose();
    await Promise.resolve();
    expect(fonts.delete).toHaveBeenCalledOnce();
  });

  it('keeps rendering available when a configured face is invalid or fails to load', async () => {
    const fonts = installFontMocks(async () => {
      throw new Error('font rejected');
    });
    const config: readonly FontFaceConfig[] = [
      { family: 'Broken Face', source: 'url("/broken.woff2")' },
      { family: ' ', source: 'url("/ignored.woff2")' },
    ];

    const use = useConfiguredFonts(config);
    await expect(use.ready).resolves.toBeUndefined();

    expect(fonts.add).toHaveBeenCalledOnce();
    expect(fonts.delete).toHaveBeenCalledOnce();
    use.dispose();
  });
});

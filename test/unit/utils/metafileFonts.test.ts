import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMetafileFonts } from '../../../src/utils/metafileFonts';
import { metricFont, metricEot } from '../helpers/metricFont';

afterEach(() => vi.unstubAllGlobals());
describe('metafile font resources', () => {
  it('uses permitted embedded font data and honors resource opt-outs even after caching', async () => {
    const face = {
      family: 'Metric Test',
      renderFamily: 'embedded-metric',
      weight: '400' as const,
      style: 'normal' as const,
      data: metricEot(metricFont()),
    };
    expect(await loadMetafileFonts(undefined, ['Metric Test'], undefined, [face])).toHaveLength(1);
    expect(
      await loadMetafileFonts(undefined, ['Metric Test'], undefined, [face], { maxFaces: 0 }),
    ).toEqual([]);
    expect(
      await loadMetafileFonts(undefined, ['Metric Test'], undefined, [face], {
        maxDecompressedBytesPerFace: 1,
      }),
    ).toEqual([]);
    expect(
      await loadMetafileFonts(undefined, ['Metric Test'], undefined, [face], {
        maxTotalDecompressedBytes: 0,
      }),
    ).toEqual([]);
    expect(
      await loadMetafileFonts(undefined, ['Metric Test'], undefined, [face], {
        maxProcessingMs: 0,
      }),
    ).toEqual([]);
  });
  it('uses a configured face when an embedded face is rejected by policy', async () => {
    const face = {
      family: 'Metric Test',
      renderFamily: 'embedded-metric',
      weight: '400' as const,
      style: 'normal' as const,
      data: metricEot(metricFont()),
    };
    const host = { family: 'Metric Test', source: metricFont({ typo: true }) };
    const result = await loadMetafileFonts([host], ['Metric Test'], undefined, [face], {
      maxInputBytesPerFace: 0,
    });
    expect(result[0].metadata?.ascent).toBe(800);
  });
  it('shares URL font bytes across slides and restricts loading to requested families', async () => {
    const fetcher = vi.fn(async () => new Response(metricFont({ typo: true })));
    vi.stubGlobal('fetch', fetcher);
    const config = [
      { family: 'Metric Test', source: 'url("/font.ttf")' },
      { family: 'Other', source: 'url("/other.ttf")' },
    ];
    const [a, b] = await Promise.all([
      loadMetafileFonts(config, ['Metric Test']),
      loadMetafileFonts(config, ['metric test']),
    ]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(a[0].metadata?.ascent).toBe(800);
    expect(b[0].bytes).toEqual(a[0].bytes);
  });
  it('supports supplied bytes without fetching and preserves family/style metadata', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const bytes = metricFont(),
      result = await loadMetafileFonts(
        [{ family: 'Metric Test', source: bytes, descriptors: { weight: '700', style: 'italic' } }],
        ['Metric Test'],
      );
    expect(result[0]).toMatchObject({ family: 'Metric Test', weight: '700', style: 'italic' });
    expect(result[0].bytes).toEqual(bytes);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('keeps local-only faces and failed URLs on the existing browser font fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    );
    expect(
      await loadMetafileFonts(
        [
          { family: 'Metric Test', source: 'local(Arial)' },
          { family: 'Metric Test', source: 'url("/missing.ttf")' },
        ],
        ['Metric Test'],
      ),
    ).toEqual([]);
  });
  it('does not fetch resources for an already disposed slide', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const controller = new AbortController();
    controller.abort();
    expect(
      await loadMetafileFonts(
        [{ family: 'Metric Test', source: 'url("/font.ttf")' }],
        ['Metric Test'],
        controller.signal,
      ),
    ).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

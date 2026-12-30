import { describe, expect, it, vi } from 'vitest';
import { loadTestFontProfile, loadCaseFontProfile } from '../../../test/pages/fontProfile';

describe('loadTestFontProfile', () => {
  it.each(['office', 'gdi', 'powerpoint-mac'] as const)(
    'retains explicit metafile placement %s',
    async (mode) => {
      const fetchImpl = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              version: 1,
              id: 'native',
              fontFaces: [{ family: 'Own font', path: 'own.ttf' }],
              metafileTextMetrics: mode,
            }),
          ),
      );
      expect((await loadTestFontProfile('native.json', fetchImpl)).metafileTextMetrics).toBe(mode);
    },
  );
  it.each(['unknown', null, 42])('rejects an invalid metafile placement %s', async (mode) => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            version: 1,
            id: 'native',
            fontFaces: [{ family: 'Own font', path: 'own.ttf' }],
            metafileTextMetrics: mode,
          }),
        ),
    );
    await expect(loadTestFontProfile('native.json', fetchImpl)).rejects.toThrow(
      'metafileTextMetrics',
    );
  });
  it('loads a local testdata profile into renderSlide fontFaces', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            version: 1,
            id: ' office-zh ',
            fontFaces: [
              {
                family: 'Microsoft YaHei',
                path: 'msyh.ttc',
                descriptors: { weight: '400' },
              },
            ],
          }),
          { status: 200 },
        ),
    );

    const profile = await loadTestFontProfile('font-profiles/office-zh.json', fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith('/testdata/font-profiles/office-zh.json');
    expect(profile).toEqual({
      id: 'office-zh',
      fontFaces: [
        {
          family: 'Microsoft YaHei',
          source: 'url("/testdata/msyh.ttc")',
          descriptors: { weight: '400' },
        },
      ],
    });
  });

  it.each(['../escape.json', '/absolute.json', 'https://example.com/profile.json'])(
    'rejects non-local profile reference %s',
    async (profileRef) => {
      await expect(loadTestFontProfile(profileRef, vi.fn())).rejects.toThrow(
        'local testdata-relative path',
      );
    },
  );

  it('returns an empty profile when no reference is configured', async () => {
    await expect(loadTestFontProfile(null, vi.fn())).resolves.toEqual({
      id: null,
      fontFaces: undefined,
    });
  });
});

describe('loadCaseFontProfile', () => {
  it('uses the server-selected case profile for the interactive viewer', async () => {
    const fetchImpl = vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url.startsWith('/api/')
              ? { fontProfile: 'font-profiles/native.json' }
              : {
                  version: 1,
                  id: 'native-fonts',
                  fontFaces: [{ family: 'Avenir Next LT Pro', path: 'fonts/avenir.ttf' }],
                },
          ),
        ),
    );
    const profile = await loadCaseFontProfile('sample', 'windows', fetchImpl);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      '/api/render-profile/sample?source=windows',
      '/testdata/font-profiles/native.json',
    ]);
    expect(profile.id).toBe('native-fonts');
    expect(profile.fontFaces?.[0].family).toBe('Avenir Next LT Pro');
  });

  it('keeps unconfigured cases on host fonts', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ fontProfile: null })));
    await expect(loadCaseFontProfile('sample', '', fetchImpl)).resolves.toEqual({
      id: null,
      fontFaces: undefined,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each(['../escape', 'a/b', '..', 'https://example.com'])(
    'rejects an invalid case stem %s before fetching',
    async (stem) => {
      const fetchImpl = vi.fn();
      await expect(loadCaseFontProfile(stem, '', fetchImpl)).rejects.toThrow('case stem');
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it('rejects an unsafe server profile instead of fetching it', async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ fontProfile: '../outside.json' })),
    );
    await expect(loadCaseFontProfile('sample', '', fetchImpl)).rejects.toThrow('testdata-relative');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe('binary font profile transport', () => {
  it('loads opted-in font bytes for native font compatibility processing', async () => {
    const bytes = new Uint8Array([0, 1, 0, 0]);
    const fetchImpl = vi.fn(async (url: string) =>
      url.endsWith('.json')
        ? new Response(
            JSON.stringify({
              version: 1,
              id: 'bytes',
              fontFaces: [{ family: 'Own font', path: 'fonts/own.ttf', loadAs: 'bytes' }],
            }),
          )
        : new Response(bytes),
    );
    const profile = await loadTestFontProfile('font-profiles/bytes.json', fetchImpl);
    expect(profile.fontFaces?.[0].source).toEqual(bytes);
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      '/testdata/font-profiles/bytes.json',
      '/testdata/fonts/own.ttf',
    ]);
  });
  it('reports failed byte font requests', async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      url.endsWith('.json')
        ? new Response(
            JSON.stringify({
              version: 1,
              id: 'bytes',
              fontFaces: [{ family: 'Own font', path: 'fonts/own.ttf', loadAs: 'bytes' }],
            }),
          )
        : new Response('', { status: 404 }),
    );
    await expect(loadTestFontProfile('font-profiles/bytes.json', fetchImpl)).rejects.toThrow(
      'HTTP 404',
    );
  });
  it('rejects an unknown font transport', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            version: 1,
            id: 'bytes',
            fontFaces: [{ family: 'Own font', path: 'fonts/own.ttf', loadAs: 'unknown' }],
          }),
        ),
    );
    await expect(loadTestFontProfile('font-profiles/bytes.json', fetchImpl)).rejects.toThrow(
      'loadAs',
    );
  });
});

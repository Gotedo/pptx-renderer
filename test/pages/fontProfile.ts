import type { FontFaceConfig } from '../../src/renderer/ConfiguredFontLoader';

interface FontProfileFace {
  family: string;
  path: string;
  descriptors?: FontFaceDescriptors;
  loadAs?: 'css' | 'bytes';
}

interface FontProfileFile {
  version: number;
  id: string;
  fontFaces: FontProfileFace[];
  metafileTextMetrics?: 'office' | 'gdi' | 'powerpoint-mac';
}

export interface LoadedTestFontProfile {
  id: string | null;
  fontFaces: readonly FontFaceConfig[] | undefined;
  metafileTextMetrics?: 'office' | 'gdi' | 'powerpoint-mac';
}

type FetchProfile = (
  input: string,
) => Promise<Pick<Response, 'ok' | 'status' | 'json'> & Partial<Pick<Response, 'arrayBuffer'>>>;

function assertLocalRelativePath(value: string, label: string, suffix?: string): void {
  const segments = value.split('/');
  const validCharacters = /^[A-Za-z0-9._/-]+$/u.test(value);
  if (
    !value ||
    value.startsWith('/') ||
    value.includes('://') ||
    segments.includes('..') ||
    !validCharacters ||
    (suffix !== undefined && !value.endsWith(suffix))
  ) {
    throw new Error(`${label} must be a local testdata-relative path`);
  }
}

function parseProfile(data: unknown): FontProfileFile {
  if (!data || typeof data !== 'object') throw new Error('Font profile must be a JSON object');
  const candidate = data as Partial<FontProfileFile>;
  if (candidate.version !== 1 || typeof candidate.id !== 'string' || !candidate.id.trim()) {
    throw new Error('Font profile requires version=1 and a non-empty id');
  }
  if (!Array.isArray(candidate.fontFaces) || candidate.fontFaces.length === 0) {
    throw new Error('Font profile requires at least one font face');
  }
  if (
    candidate.metafileTextMetrics !== undefined &&
    !['office', 'gdi', 'powerpoint-mac'].includes(candidate.metafileTextMetrics)
  ) {
    throw new Error('Invalid metafileTextMetrics in font profile');
  }
  for (const face of candidate.fontFaces) {
    if (!face || typeof face.family !== 'string' || !face.family.trim()) {
      throw new Error('Each font profile face requires a non-empty family');
    }
    if (typeof face.path !== 'string') {
      throw new Error('Each font profile face requires a local font path');
    }
    assertLocalRelativePath(face.path, 'Font face path');
    if (face.loadAs !== undefined && face.loadAs !== 'css' && face.loadAs !== 'bytes') {
      throw new Error('Font face loadAs must be css or bytes');
    }
  }
  return candidate as FontProfileFile;
}

/** Load an optional ignored testdata font profile for native-oracle reproduction. */
export async function loadTestFontProfile(
  profileRef: string | null,
  fetchImpl: FetchProfile = fetch,
): Promise<LoadedTestFontProfile> {
  if (!profileRef) return { id: null, fontFaces: undefined };
  assertLocalRelativePath(profileRef, 'Font profile reference', '.json');

  const response = await fetchImpl(`/testdata/${profileRef}`);
  if (!response.ok) {
    throw new Error(`Unable to load font profile ${profileRef}: HTTP ${response.status}`);
  }
  const profile = parseProfile(await response.json());
  return {
    id: profile.id.trim(),
    ...(profile.metafileTextMetrics ? { metafileTextMetrics: profile.metafileTextMetrics } : {}),
    fontFaces: await Promise.all(
      profile.fontFaces.map(async (face) => {
        let source: FontFaceConfig['source'] = `url("/testdata/${face.path}")`;
        if (face.loadAs === 'bytes') {
          const font = await fetchImpl(`/testdata/${face.path}`);
          if (!font.ok) throw new Error(`Unable to load font ${face.path}: HTTP ${font.status}`);
          if (!font.arrayBuffer) throw new Error('Byte font response requires arrayBuffer');
          const bytes = await font.arrayBuffer();
          if (bytes.byteLength > 16 * 1024 * 1024)
            throw new Error('Font profile byte font limit exceeded');
          source = new Uint8Array(bytes);
        }
        return { family: face.family.trim(), source, descriptors: face.descriptors };
      }),
    ),
  };
}

/** Share the scoring server's font selection with interactive comparison pages. */
export async function loadCaseFontProfile(
  testFile: string,
  source = '',
  fetchImpl: FetchProfile = fetch,
): Promise<LoadedTestFontProfile> {
  if (
    !testFile.trim() ||
    testFile !== testFile.trim() ||
    ['.', '..'].includes(testFile) ||
    /[/\\\u0000]/u.test(testFile)
  ) {
    throw new Error('Invalid test case stem');
  }
  if (source && source !== 'windows') throw new Error('Invalid testdata source');
  const suffix = source === 'windows' ? '?source=windows' : '';
  const response = await fetchImpl(`/api/render-profile/${encodeURIComponent(testFile)}${suffix}`);
  if (!response.ok) throw new Error(`Unable to resolve case font profile: HTTP ${response.status}`);
  const config = await response.json();
  if (
    !config ||
    typeof config !== 'object' ||
    (config.fontProfile !== null && typeof config.fontProfile !== 'string')
  ) {
    throw new Error('Invalid case font profile response');
  }
  return loadTestFontProfile(config.fontProfile, fetchImpl);
}

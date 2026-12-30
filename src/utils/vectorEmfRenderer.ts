import type { FontFaceConfig } from '../renderer/ConfiguredFontLoader';
import type { EmbeddedFontFaceData } from '../model/Presentation';
import type { EmbeddedFontLimits } from '../renderer/EmbeddedFontLoader';
import { loadMetafileFonts } from './metafileFonts';
import { roundEmfRectangularClips, type EmfRasterSize } from './emfRectClips';
import { normalizePowerPointMacSvgText } from './emfNaturalText';
import {
  getEmfFrameViewBox,
  normalizeEmfTextPositions,
  normalizePowerPointMacCurrentPosition,
  normalizeSvgTextCoordinates,
  readEmfFontRequests,
  type EmfFontMetrics,
} from './emfNativeText';

export interface VectorEmfOptions {
  fontFaces?: readonly FontFaceConfig[];
  embeddedFonts?: readonly EmbeddedFontFaceData[];
  embeddedFontLimits?: EmbeddedFontLimits;
  textMetrics?: 'office' | 'gdi' | 'powerpoint-mac';
  /** Full source-picture size in layout pixels, before srcRect cropping. */
  rasterSize?: EmfRasterSize;
  signal?: AbortSignal;
}

function base64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 16384)
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 16384)));
  return btoa(chunks.join(''));
}

/** Replay pure-vector EMF pictures; existing embedded-PDF/bitmap lanes retain priority. */
export async function renderVectorEmfSvg(
  data: Uint8Array,
  options: VectorEmfOptions,
): Promise<string | null> {
  if (options.signal?.aborted || data.length < 88 || data.length > 32 * 1024 * 1024) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(40, true) !== 0x464d4520) return null;
  const fonts = await loadMetafileFonts(
    options.fontFaces,
    readEmfFontRequests(data),
    options.signal,
    options.embeddedFonts,
    options.embeddedFontLimits,
  );
  if (options.signal?.aborted) return null;
  const metrics = fonts.filter((face): face is typeof face & EmfFontMetrics => !!face.metadata);
  const positioned =
    options.textMetrics === 'powerpoint-mac' ? normalizePowerPointMacCurrentPosition(data) : data;
  const input =
    options.textMetrics === 'gdi' ? positioned : normalizeEmfTextPositions(positioned, metrics);
  const { convertMetafileToSvgTree, svgTreeToString } = await import('emf-converter');
  if (options.signal?.aborted) return null;
  const tree = await convertMetafileToSvgTree(input, {
    fonts: fonts.map((face) => face.bytes),
    gdiAntialias: true,
    maxCanvasDimension: 4096,
    maxRecords: 100000,
    timeoutMs: 15000,
    signal: options.signal,
  });
  if (!tree || options.signal?.aborted) return null;
  normalizeSvgTextCoordinates(tree);
  if (options.textMetrics === 'powerpoint-mac') normalizePowerPointMacSvgText(tree, input, metrics);
  const frame = getEmfFrameViewBox(data);
  if (frame) {
    const viewport = String(tree.attrs.viewBox ?? '')
      .trim()
      .split(/[ ,]+/u)
      .map(Number);
    const inkWidth = view.getInt32(16, true) - view.getInt32(8, true) + 1;
    const inkHeight = view.getInt32(20, true) - view.getInt32(12, true) + 1;
    const sx = viewport.length === 4 && inkWidth > 0 ? viewport[2] / inkWidth : 1;
    const sy = viewport.length === 4 && inkHeight > 0 ? viewport[3] / inkHeight : 1;
    if (Number.isFinite(sx) && Number.isFinite(sy) && sx > 0 && sy > 0)
      tree.attrs.viewBox = [
        frame.left * sx,
        frame.top * sy,
        frame.width *
          sx *
          (options.textMetrics === 'powerpoint-mac' && inkWidth > 1
            ? inkWidth / (inkWidth - 1)
            : 1),
        frame.height *
          sy *
          (options.textMetrics === 'powerpoint-mac' && inkHeight > 1
            ? inkHeight / (inkHeight - 1)
            : 1),
      ].join(' ');
  }
  if (options.textMetrics === 'powerpoint-mac' && options.rasterSize)
    roundEmfRectangularClips(tree, options.rasterSize);
  tree.attrs.preserveAspectRatio = 'none';
  if (fonts.length) {
    const usedFamilies = new Set<string>();
    const collect = (node: typeof tree) => {
      const family = node.attrs['font-family'];
      if (typeof family === 'string')
        usedFamilies.add(
          family
            .trim()
            .replace(/^['"]|['"]$/gu, '')
            .toLowerCase(),
        );
      for (const child of node.children ?? []) collect(child);
    };
    collect(tree);
    const css = fonts
      .map((face) => {
        const families = [...new Set([face.family, ...(face.metadata?.families ?? [])])].filter(
          (family) => usedFamilies.has(family.trim().toLowerCase()),
        );
        if (!families.length) return '';
        const source = `url(data:application/octet-stream;base64,${base64(face.bytes)})`;
        return families
          .map(
            (family) =>
              `@font-face{font-family:${JSON.stringify(family)};font-weight:${/^(?:[1-9]00|normal|bold)$/u.test(face.weight) ? face.weight : '400'};font-style:${face.style === 'italic' ? 'italic' : 'normal'};src:${source};}`,
          )
          .join('');
      })
      .join('');
    // Serialize the stylesheet as XML text so font names cannot introduce markup.
    tree.children = [{ tag: 'style', attrs: {}, text: css }, ...(tree.children ?? [])];
  }
  return svgTreeToString(tree);
}

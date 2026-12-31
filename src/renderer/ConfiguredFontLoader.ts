import { prepareLegacyKerning } from '../utils/legacyKerning';
import { readTrueTypeMetadata } from '../utils/trueTypeMetadata';
import { readFontUnderlineMetrics, type FontUnderlineMetrics } from '../utils/fontUnderlineMetrics';
import { roundFontAdvances } from '../utils/fontAdvances';
import { readFontGlyphCoverage, type FontGlyphCoverage } from '../utils/fontGlyphCoverage';
import { addIntrinsicItalicShear, addNativeBoldTransform } from '../utils/fontItalicShear';

/** Host-provided font faces used to reproduce fonts that are not embedded in a PPTX. */

export interface FontFaceConfig {
  /** CSS family name used by the presentation, for example "微软雅黑". */
  family: string;
  /** A FontFace CSS source such as `url(...)`/`local(...)`, or decoded font bytes. */
  source: string | ArrayBuffer | Uint8Array<ArrayBuffer>;
  /** Optional native FontFace descriptors. Complete percentage ascent/descent/gap
   * overrides also define the line unit used for DrawingML percentage spacing. */
  descriptors?: FontFaceDescriptors;
}

export type FontLineHeightUnitResolver = (
  family: string,
  bold: boolean,
  italic: boolean,
) => number | undefined;

export interface FontFaceMetrics {
  /** Unknown when the original font's physical weight cannot be inspected. */
  syntheticBold?: boolean;
  /** Unknown when the requested slant cannot be verified from original bytes. */
  syntheticItalic?: boolean;
  /** Physical hhea/USE_TYPO_METRICS line bounds for inspected static TrueType faces. */
  lineMetrics?: { unitsPerEm: number; ascent: number; descent: number };
  /** Original Windows ascent/descent, distinct from CSS and typographic line metrics. */
  windowsLineMetrics?: { unitsPerEm: number; ascent: number; descent: number };
  underline?: FontUnderlineMetrics;
  /** Undefined lookup means coverage cannot be proved from this configured face. */
  hasGlyph?: FontGlyphCoverage;
}

export type FontFaceMetricsResolver = (
  family: string,
  bold: boolean,
  italic: boolean,
) => FontFaceMetrics | undefined;

export interface FontAdvanceFace {
  family: string;
  ready: Promise<void>;
  /** True only while a derived native-bold face is successfully loaded. */
  readonly nativeSyntheticBold?: boolean;
}

export type FontAdvanceResolver = (
  family: string,
  points: number,
  bold: boolean,
  italic: boolean,
  nativeBold?: boolean,
) => FontAdvanceFace | undefined;

interface LoadedFace {
  fontFace: FontFace;
  ready: Promise<void>;
  registered: boolean;
  family: string;
  weight: [number, number];
  italic: boolean;
  lineHeightUnit: number | undefined;
  physicalWeight?: number;
  lineMetrics?: FontFaceMetrics['lineMetrics'];
  physicalItalic?: boolean;
  windowsLineMetrics?: FontFaceMetrics['windowsLineMetrics'];
  underline?: FontUnderlineMetrics;
  hasGlyph?: FontGlyphCoverage;
  descriptors?: FontFaceDescriptors;
  advanceBytes?: Uint8Array;
  advanceVariants?: Map<string, { face: LoadedFace; use: FontAdvanceFace } | null>;
}

interface LoadedConfig {
  faces: LoadedFace[];
  references: number;
  advanceCount: number;
  advanceBytes: number;
}

interface ConfiguredFontUse {
  ready: Promise<void>;
  lineHeightUnit: FontLineHeightUnitResolver;
  faceMetrics: FontFaceMetricsResolver;
  advanceFont: FontAdvanceResolver;
  dispose(): void;
}

const loadedByConfig = new WeakMap<readonly FontFaceConfig[], LoadedConfig>();
let advanceFamilyId = 0;

function familyKey(family: string): string {
  return family
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .toLowerCase();
}

function percentage(value: string | undefined): number | undefined {
  if (!value || !/^\d+(?:\.\d+)?%$/.test(value.trim())) return undefined;
  const number = parseFloat(value);
  return Number.isFinite(number) ? number : undefined;
}

function explicitLineHeightUnit(descriptors: FontFaceDescriptors | undefined): number | undefined {
  const ascent = percentage(descriptors?.ascentOverride);
  const descent = percentage(descriptors?.descentOverride);
  const gap = percentage(descriptors?.lineGapOverride);
  if (ascent === undefined || descent === undefined || gap === undefined) return undefined;
  const unit = (ascent + descent + gap) / 100;
  return unit > 0 && Number.isFinite(unit) ? unit : undefined;
}

function weightRange(value = 'normal'): [number, number] {
  if (value === 'normal') return [400, 400];
  if (value === 'bold') return [700, 700];
  const weights = value.trim().split(/\s+/).map(Number);
  return [weights[0], weights[1] ?? weights[0]];
}

function findFace(
  faces: LoadedFace[],
  family: string,
  bold: boolean,
  italic: boolean,
): LoadedFace | undefined {
  const matching = faces.filter((face) => face.registered && face.family === familyKey(family));
  if (!matching.length) return undefined;
  const target = bold ? 700 : 400;
  const distance = (face: LoadedFace): number =>
    (face.italic === italic ? 0 : 10000) +
    Math.max(face.weight[0] - target, target - face.weight[1], 0);
  return matching.reduce((best, face) => (distance(face) < distance(best) ? face : best));
}

function faceMetrics(
  face: LoadedFace | undefined,
  bold: boolean,
  italic = false,
): FontFaceMetrics | undefined {
  if (!face) return;
  const syntheticBold =
    !bold || face.weight[1] >= 600
      ? false
      : face.physicalWeight === undefined
        ? undefined
        : face.physicalWeight < 600;
  return {
    syntheticBold,
    syntheticItalic: !italic
      ? false
      : face.physicalItalic === undefined
        ? undefined
        : !face.physicalItalic,
    lineMetrics: face.lineMetrics && { ...face.lineMetrics },
    windowsLineMetrics: face.windowsLineMetrics && { ...face.windowsLineMetrics },
    underline: face.underline && { ...face.underline },
    hasGlyph: face.hasGlyph,
  };
}

function normalizeSource(source: FontFaceConfig['source']): string | BufferSource {
  if (typeof source === 'string') return source;
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const prepared = prepareLegacyKerning(bytes);
  return prepared.buffer instanceof ArrayBuffer
    ? (prepared as Uint8Array<ArrayBuffer>)
    : new Uint8Array(prepared);
}

function removeFace(face: LoadedFace): void {
  if (!face.registered) return;
  document.fonts.delete(face.fontFace);
  face.registered = false;
}

function createLoadedFace(config: FontFaceConfig, nativeAdvances = true): LoadedFace | undefined {
  if (!config.family.trim()) return undefined;

  let fontFace: FontFace;
  let source: string | BufferSource;
  try {
    source = normalizeSource(config.source);
    fontFace = new FontFace(config.family.trim(), source, config.descriptors);
    document.fonts.add(fontFace);
  } catch {
    return undefined;
  }

  const bytes =
    typeof config.source === 'string'
      ? undefined
      : config.source instanceof Uint8Array
        ? config.source
        : new Uint8Array(config.source);
  const metadata = bytes && readTrueTypeMetadata(bytes);
  const metricOverride = [
    config.descriptors?.ascentOverride,
    config.descriptors?.descentOverride,
    config.descriptors?.lineGapOverride,
  ].some((value) => value !== undefined && value !== 'normal');
  const loaded: LoadedFace = {
    fontFace,
    registered: true,
    ready: Promise.resolve(),
    family: familyKey(config.family),
    weight: weightRange(config.descriptors?.weight),
    italic: /^(?:italic|oblique)/.test(config.descriptors?.style ?? ''),
    lineHeightUnit: explicitLineHeightUnit(fontFace),
    physicalWeight: metadata?.weight,
    lineMetrics:
      metadata && !metadata.variable && !metricOverride
        ? {
            unitsPerEm: metadata.unitsPerEm,
            ascent: metadata.ascent,
            descent: Math.abs(metadata.descent),
          }
        : undefined,
    physicalItalic:
      metadata &&
      (metadata.italic || (metadata.italicAngle !== undefined && metadata.italicAngle !== 0)),
    windowsLineMetrics: metadata && {
      unitsPerEm: metadata.unitsPerEm,
      ascent: metadata.windowsAscent,
      descent: metadata.windowsDescent,
    },
    underline: bytes && readFontUnderlineMetrics(bytes),
    hasGlyph: nativeAdvances && bytes ? readFontGlyphCoverage(bytes) : undefined,
    descriptors: config.descriptors && { ...config.descriptors },
  };
  if (nativeAdvances && typeof source !== 'string' && source.byteLength <= 16 * 1024 * 1024) {
    loaded.advanceBytes =
      source instanceof ArrayBuffer
        ? new Uint8Array(source.slice(0))
        : new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice();
    loaded.advanceVariants = new Map();
  }
  try {
    loaded.ready = fontFace.load().then(
      () => undefined,
      () => removeFace(loaded),
    );
  } catch {
    removeFace(loaded);
  }
  return loaded;
}

/**
 * Register caller-owned font faces before slide nodes are laid out.
 * Invalid or unloadable faces fall back to the renderer's normal CSS font stack.
 */
export function useConfiguredFonts(
  config: readonly FontFaceConfig[] | undefined,
): ConfiguredFontUse {
  if (
    !config?.length ||
    typeof FontFace === 'undefined' ||
    typeof document === 'undefined' ||
    !document.fonts
  ) {
    return {
      ready: Promise.resolve(),
      lineHeightUnit: () => undefined,
      faceMetrics: () => undefined,
      advanceFont: () => undefined,
      dispose() {},
    };
  }

  let loaded = loadedByConfig.get(config);
  if (!loaded) {
    loaded = {
      faces: config.flatMap((face) => {
        const created = createLoadedFace(face);
        return created ? [created] : [];
      }),
      references: 0,
      advanceCount: 0,
      advanceBytes: 0,
    };
    loadedByConfig.set(config, loaded);
  }
  loaded.references++;

  let disposed = false;
  return {
    ready: Promise.allSettled(loaded.faces.map((face) => face.ready)).then(() => undefined),
    lineHeightUnit: (family, bold, italic) =>
      disposed ? undefined : findFace(loaded.faces, family, bold, italic)?.lineHeightUnit,
    faceMetrics: (family, bold, italic) =>
      disposed
        ? undefined
        : faceMetrics(findFace(loaded.faces, family, bold, italic), bold, italic),
    advanceFont: (family, points, bold, italic, nativeBold = false) => {
      if (disposed || !Number.isFinite(points) || points < 1 || points > 512) return;
      const face = findFace(loaded.faces, family, bold, italic);
      if (!face?.advanceBytes || !face.advanceVariants) return;
      const additionalItalic = italic && !face.italic && face.physicalItalic === true;
      const additionalBold = nativeBold && faceMetrics(face, bold)?.syntheticBold === true;
      const key = `${points}:${additionalItalic ? 'italic' : 'normal'}:${additionalBold ? 'nativeBold' : 'normal'}`;
      const cached = face.advanceVariants.get(key);
      if (cached !== undefined) return cached?.face.registered ? cached.use : undefined;
      // Live handles retain their variants: do not evict faces still referenced by DOM.
      if (
        face.advanceVariants.size >= 128 ||
        loaded.advanceCount >= 128 ||
        loaded.advanceBytes + face.advanceBytes.length > 64 * 1024 * 1024
      )
        return;
      let prepared = roundFontAdvances(face.advanceBytes, points);
      const boldFont = additionalBold ? addNativeBoldTransform(prepared, points) : prepared;
      const transformedBold = boldFont !== prepared;
      // Native additional italic shears the already transformed bold glyph.
      const slanted = additionalItalic ? addIntrinsicItalicShear(boldFont) : boldFont;
      const transformed = slanted !== boldFont;
      prepared = slanted;
      if (prepared === face.advanceBytes) {
        face.advanceVariants.set(key, null);
        return;
      }
      if (loaded.advanceBytes + prepared.length > 64 * 1024 * 1024) return;
      const alias = `__pptxAdvance${++advanceFamilyId}`;
      const variant = createLoadedFace(
        {
          family: alias,
          source: new Uint8Array(prepared),
          descriptors: transformed ? { ...face.descriptors, style: 'italic' } : face.descriptors,
        },
        false,
      );
      if (!variant) {
        face.advanceVariants.set(key, null);
        return;
      }
      const use = {
        family: alias,
        ready: variant.ready,
        get nativeSyntheticBold() {
          return (
            additionalBold &&
            transformedBold &&
            variant.registered &&
            variant.fontFace.status === 'loaded'
          );
        },
      };
      face.advanceVariants.set(key, { face: variant, use });
      loaded.advanceCount++;
      loaded.advanceBytes += prepared.length;
      return use;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      loaded!.references--;
      if (loaded!.references > 0) return;
      for (const face of loaded!.faces) {
        for (const variant of face.advanceVariants?.values() ?? []) {
          if (variant) removeFace(variant.face);
        }
        face.advanceVariants?.clear();
        face.advanceBytes = undefined;
        removeFace(face);
      }
      loadedByConfig.delete(config);
    },
  };
}

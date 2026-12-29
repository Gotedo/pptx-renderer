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

interface LoadedFace {
  fontFace: FontFace;
  ready: Promise<void>;
  registered: boolean;
  family: string;
  weight: [number, number];
  italic: boolean;
  lineHeightUnit: number | undefined;
}

interface LoadedConfig {
  faces: LoadedFace[];
  references: number;
}

interface ConfiguredFontUse {
  ready: Promise<void>;
  lineHeightUnit: FontLineHeightUnitResolver;
  dispose(): void;
}

const loadedByConfig = new WeakMap<readonly FontFaceConfig[], LoadedConfig>();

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

function findLineHeightUnit(
  faces: LoadedFace[],
  family: string,
  bold: boolean,
  italic: boolean,
): number | undefined {
  const matching = faces.filter((face) => face.registered && face.family === familyKey(family));
  if (!matching.length) return undefined;
  const target = bold ? 700 : 400;
  const distance = (face: LoadedFace): number =>
    (face.italic === italic ? 0 : 10000) +
    Math.max(face.weight[0] - target, target - face.weight[1], 0);
  const selected = matching.reduce((best, face) => (distance(face) < distance(best) ? face : best));
  return selected.lineHeightUnit;
}

function normalizeSource(source: FontFaceConfig['source']): string | BufferSource {
  if (!(source instanceof Uint8Array)) return source;
  return source.buffer instanceof ArrayBuffer ? source : new Uint8Array(source);
}

function removeFace(face: LoadedFace): void {
  if (!face.registered) return;
  document.fonts.delete(face.fontFace);
  face.registered = false;
}

function createLoadedFace(config: FontFaceConfig): LoadedFace | undefined {
  if (!config.family.trim()) return undefined;

  let fontFace: FontFace;
  try {
    fontFace = new FontFace(
      config.family.trim(),
      normalizeSource(config.source),
      config.descriptors,
    );
    document.fonts.add(fontFace);
  } catch {
    return undefined;
  }

  const loaded: LoadedFace = {
    fontFace,
    registered: true,
    ready: Promise.resolve(),
    family: familyKey(config.family),
    weight: weightRange(config.descriptors?.weight),
    italic: /^(?:italic|oblique)/.test(config.descriptors?.style ?? ''),
    lineHeightUnit: explicitLineHeightUnit(fontFace),
  };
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
    return { ready: Promise.resolve(), lineHeightUnit: () => undefined, dispose() {} };
  }

  let loaded = loadedByConfig.get(config);
  if (!loaded) {
    loaded = {
      faces: config.flatMap((face) => {
        const created = createLoadedFace(face);
        return created ? [created] : [];
      }),
      references: 0,
    };
    loadedByConfig.set(config, loaded);
  }
  loaded.references++;

  let disposed = false;
  return {
    ready: Promise.allSettled(loaded.faces.map((face) => face.ready)).then(() => undefined),
    lineHeightUnit: (family, bold, italic) =>
      disposed ? undefined : findLineHeightUnit(loaded.faces, family, bold, italic),
    dispose(): void {
      if (disposed) return;
      disposed = true;
      loaded!.references--;
      if (loaded!.references > 0) return;
      for (const face of loaded!.faces) removeFace(face);
      loadedByConfig.delete(config);
    },
  };
}

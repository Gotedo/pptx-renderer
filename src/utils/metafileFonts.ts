import { decompressMtx } from 'mtx-decompressor';
import type { FontFaceConfig } from '../renderer/ConfiguredFontLoader';
import {
  extractEotPayload,
  resolveEmbeddedFontLimits,
  type EmbeddedFontLimits,
} from '../renderer/EmbeddedFontLoader';
import type { EmbeddedFontFaceData } from '../model/Presentation';
import { readTrueTypeMetadata, type TrueTypeMetadata } from './trueTypeMetadata';

export interface MetafileFontData {
  family: string;
  bytes: Uint8Array<ArrayBuffer>;
  weight: string;
  style: string;
  metadata?: TrueTypeMetadata;
}

const MAX_FONT_BYTES = 16 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const cached = new WeakMap<object, Promise<MetafileFontData | undefined>>();
const familyKey = (value: string) =>
  value
    .trim()
    .replace(/^['"]|['"]$/gu, '')
    .toLowerCase();

async function readFontUrl(source: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  // local() fonts remain browser-resolved; raw bytes are available only for an
  // explicitly supplied URL or binary source. Do not search installed fonts.
  const match = source.match(
    /^url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)]+))\s*\)(?:\s+format\([^)]*\))?\s*$/u,
  );
  if (!match) return;
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(match[1] ?? match[2] ?? match[3], { signal: controller.signal });
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_FONT_BYTES) return;
    if (!response.body) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length <= MAX_FONT_BYTES ? bytes : undefined;
    }
    const reader = response.body.getReader(),
      chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.length;
      if (total > MAX_FONT_BYTES) {
        await reader.cancel();
        return;
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    return bytes;
  } finally {
    clearTimeout(timer);
  }
}

function suppliedFace(face: FontFaceConfig): Promise<MetafileFontData | undefined> {
  let promise = cached.get(face);
  if (!promise) {
    promise = (async () => {
      const bytes =
        typeof face.source === 'string'
          ? await readFontUrl(face.source)
          : new Uint8Array(face.source instanceof Uint8Array ? face.source : face.source.slice(0));
      if (!bytes?.length || bytes.length > MAX_FONT_BYTES) return;
      return {
        family: face.family,
        bytes,
        weight: face.descriptors?.weight ?? '400',
        style: face.descriptors?.style ?? 'normal',
        metadata: readTrueTypeMetadata(bytes),
      };
    })().catch(() => undefined);
    cached.set(face, promise);
  }
  return promise;
}

function embeddedFace(face: EmbeddedFontFaceData): Promise<MetafileFontData | undefined> {
  let promise = cached.get(face);
  if (!promise) {
    promise = Promise.resolve()
      .then(() => {
        const payload = extractEotPayload(face.data, MAX_FONT_BYTES);
        const decoded = decompressMtx(payload.bytes, {
          compressed: payload.compressed,
          encrypted: payload.encrypted,
        });
        if (!decoded.length || decoded.length > MAX_FONT_BYTES) return;
        const bytes = new Uint8Array(decoded);
        return {
          family: face.family,
          bytes,
          weight: face.weight,
          style: face.style,
          metadata: readTrueTypeMetadata(bytes),
        };
      })
      .catch(() => undefined);
    cached.set(face, promise);
  }
  return promise;
}

/** Load only fonts declared by this metafile, reusing explicit presentation/host resources. */
export async function loadMetafileFonts(
  configured: readonly FontFaceConfig[] | undefined,
  requests: readonly string[],
  signal?: AbortSignal,
  embedded: readonly EmbeddedFontFaceData[] = [],
  embeddedLimits: EmbeddedFontLimits = {},
): Promise<MetafileFontData[]> {
  if (signal?.aborted) return [];
  const names = new Set(requests.map(familyKey));
  const limits = resolveEmbeddedFontLimits(embeddedLimits);
  const started = performance.now();
  const loadedEmbedded: MetafileFontData[] = [];
  let embeddedBytes = 0,
    attempts = 0;
  for (const face of embedded) {
    if (!names.has(familyKey(face.family))) continue;
    if (
      signal?.aborted ||
      attempts >= limits.maxFaces ||
      performance.now() - started >= limits.maxProcessingMs ||
      embeddedBytes >= limits.maxTotalDecompressedBytes
    )
      break;
    attempts++;
    if (face.data.length > Math.min(limits.maxInputBytesPerFace, MAX_FONT_BYTES)) continue;
    const loaded = await embeddedFace(face);
    if (
      performance.now() - started > limits.maxProcessingMs ||
      !loaded ||
      loaded.bytes.length > limits.maxDecompressedBytesPerFace ||
      embeddedBytes + loaded.bytes.length > limits.maxTotalDecompressedBytes
    )
      continue;
    loadedEmbedded.push(loaded);
    embeddedBytes += loaded.bytes.length;
  }
  const embeddedKeys = new Set(
    loadedEmbedded.map((face) => `${familyKey(face.family)}:${face.weight}:${face.style}`),
  );
  const hostFaces = (configured ?? [])
    .filter(
      (face) =>
        names.has(familyKey(face.family)) &&
        !embeddedKeys.has(
          `${familyKey(face.family)}:${face.descriptors?.weight ?? '400'}:${face.descriptors?.style ?? 'normal'}`,
        ),
    )
    .slice(0, 32);
  const loaded = [...loadedEmbedded, ...(await Promise.all(hostFaces.map(suppliedFace)))];
  if (signal?.aborted) return [];
  const result: MetafileFontData[] = [];
  let total = 0;
  for (const face of loaded) {
    if (!face || total + face.bytes.length > MAX_TOTAL_BYTES) continue;
    total += face.bytes.length;
    result.push(face);
  }
  return result;
}

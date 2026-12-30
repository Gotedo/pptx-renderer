import type { TrueTypeMetadata } from './trueTypeMetadata';

export interface EmfFontMetrics {
  family: string;
  metadata: TrueTypeMetadata;
}
interface EmfRecord {
  type: number;
  offset: number;
  size: number;
}
interface LogicalFont {
  family: string;
  height: number;
  width: number;
  weight: number;
  italic: boolean;
  escapement: number;
  orientation: number;
  charset: number;
}
interface State {
  font?: LogicalFont;
  align: number;
  x: number;
  y: number;
}

function records(data: Uint8Array): EmfRecord[] | undefined {
  if (data.length < 88 || data.length > 32 * 1024 * 1024) return;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (v.getUint32(0, true) !== 1 || v.getUint32(40, true) !== 0x464d4520) return;
  const result: EmfRecord[] = [];
  for (let offset = 0; offset + 8 <= data.length; ) {
    const type = v.getUint32(offset, true),
      size = v.getUint32(offset + 4, true);
    if (size < 8 || size % 4 || size > data.length - offset || result.length >= 200000) return;
    result.push({ type, offset, size });
    if (type === 14) return result;
    offset += size;
  }
}

function logicalFont(v: DataView, record: EmfRecord): LogicalFont | undefined {
  if (record.size < 104) return;
  const at = record.offset;
  let family = '';
  for (let i = 40; i < 104; i += 2) {
    const code = v.getUint16(at + i, true);
    if (!code) break;
    family += String.fromCharCode(code);
  }
  return {
    family,
    height: v.getInt32(at + 12, true),
    width: v.getInt32(at + 16, true),
    weight: v.getInt32(at + 28, true),
    italic: v.getUint8(at + 32) !== 0,
    escapement: v.getInt32(at + 20, true),
    orientation: v.getInt32(at + 24, true),
    charset: v.getUint8(at + 35),
  };
}

/** Unicode calls in paint order, after CP and baseline normalization. */
export function readEmfNaturalText(data: Uint8Array):
  | {
      text: string;
      font?: LogicalFont;
      align: number;
      referenceX: number;
      identityMap: boolean;
      eligible: boolean;
    }[]
  | undefined {
  const list = records(data);
  if (!list) return;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const fonts = new Map<number, LogicalFont>();
  let state: { font?: LogicalFont; align: number; identityMap: boolean } = {
    align: 0,
    identityMap: true,
  };
  const stack: (typeof state)[] = [],
    result: NonNullable<ReturnType<typeof readEmfNaturalText>> = [];
  for (const record of list) {
    const { type, offset: at, size } = record;
    if (type === 82) {
      const font = logicalFont(v, record);
      if (font) fonts.set(v.getUint32(at + 8, true), font);
    } else if (type === 37 && size >= 12) {
      const handle = v.getUint32(at + 8, true);
      if (fonts.has(handle)) state.font = fonts.get(handle);
      else if (handle >= 0x80000000 && [10, 11, 12, 13, 14, 16, 17].includes(handle - 0x80000000))
        state.font = undefined;
    } else if ([38, 39, 40, 49, 93, 94, 95].includes(type) && size >= 12)
      fonts.delete(v.getUint32(at + 8, true));
    else if (type === 22 && size >= 12) state.align = v.getUint32(at + 8, true);
    else if ([9, 10, 11, 12, 17, 31, 32, 35, 36].includes(type)) {
      // Left-aligned nodes retain their decoded origin. A center/right reference
      // can only be projected directly while logical and device units coincide.
      state.identityMap = false;
    } else if (type === 33) stack.push({ ...state });
    else if (type === 34 && size >= 12) {
      const level = v.getInt32(at + 8, true),
        index = level < 0 ? stack.length + level : level - 1;
      if (index < 0 || index >= stack.length) return;
      state = stack[index];
      stack.length = index;
    } else if ([83, 96, 97, 108].includes(type)) return;
    if (type !== 84) continue;
    if (size < 76) return;
    const count = v.getUint32(at + 44, true),
      start = v.getUint32(at + 48, true);
    if (!count) continue;
    if (start < 76 || start > size || count > Math.floor((size - start) / 2)) return;
    const options = v.getUint32(at + 52, true);
    // Glyph-index calls have no Unicode association with their decoded SVG.
    if (options & 16) return;
    const text = new TextDecoder('utf-16le').decode(
      data.subarray(at + start, at + start + count * 2),
    );
    if (!text.trim()) continue;
    const font = state.font;
    result.push({
      text,
      font,
      align: state.align,
      referenceX: v.getInt32(at + 36, true),
      identityMap: state.identityMap,
      eligible:
        !!font &&
        font.height < 0 &&
        font.width === 0 &&
        font.escapement === 0 &&
        font.orientation === 0 &&
        [0, 1].includes(font.charset) &&
        !(options & ~6) &&
        !(state.align & ~30) &&
        (state.align & 6) !== 4 &&
        (state.align & 24) !== 16 &&
        v.getUint32(at + 72, true) === 0 &&
        !/[\p{M}\p{Cc}\p{Cf}]/u.test(text),
    });
  }
  return result;
}

export function readEmfFontRequests(data: Uint8Array): string[] {
  const list = records(data);
  if (!list) return [];
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength),
    names = new Map<string, string>();
  for (const record of list) {
    if (record.type !== 82) continue;
    const font = logicalFont(v, record);
    if (font?.family) names.set(font.family.toLowerCase(), font.family);
  }
  return [...names.values()];
}

function intRecord(type: number, ...values: number[]): Uint8Array {
  const bytes = new Uint8Array(8 + values.length * 4),
    v = new DataView(bytes.buffer);
  v.setUint32(0, type, true);
  v.setUint32(4, bytes.length, true);
  values.forEach((value, i) => v.setInt32(8 + i * 4, value, true));
  return bytes;
}

/**
 * PowerPoint Mac adds CP to ExtTextOutW's reference rather than replacing it.
 * Glyph paint uses natural font advances; only CP updates consume explicit Dx,
 * including for centered text. Keep authored text/rectangles and express placement as
 * absolute calls. Unverified positioning operations retain original playback.
 */
export function normalizePowerPointMacCurrentPosition(data: Uint8Array): Uint8Array {
  const list = records(data);
  if (!list) return data;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const fonts = new Map<number, boolean>();
  type Position = { x: number; y: number; align: number; known: boolean; horizontalFont: boolean };
  let state: Position = { x: 0, y: 0, align: 0, known: true, horizontalFont: false };
  const stack: Position[] = [],
    output: Uint8Array[] = [];
  let changed = false;
  const int32 = (value: number) =>
    Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
  for (const { type, offset: at, size } of list) {
    const original = data.subarray(at, at + size);
    if (type === 82 && size >= 104) {
      fonts.set(
        view.getUint32(at + 8, true),
        view.getInt32(at + 20, true) === 0 && view.getInt32(at + 24, true) === 0,
      );
    } else if (type === 37 && size >= 12) {
      const handle = view.getUint32(at + 8, true);
      if (fonts.has(handle)) state.horizontalFont = fonts.get(handle)!;
      else if (handle >= 0x80000000 && [10, 11, 12, 13, 14, 16, 17].includes(handle - 0x80000000))
        state.horizontalFont = false;
    } else if ([38, 39, 40, 49, 93, 94, 95].includes(type) && size >= 12) {
      fonts.delete(view.getUint32(at + 8, true));
    } else if (type === 22 && size >= 12) state.align = view.getUint32(at + 8, true);
    else if ((type === 27 || type === 54) && size >= 16) {
      state.x = view.getInt32(at + 8, true);
      state.y = view.getInt32(at + 12, true);
      state.known = true;
    } else if ([5, 6, 88, 89].includes(type)) {
      const small = type === 88 || type === 89,
        stride = small ? 4 : 8;
      const count = size >= 28 ? view.getUint32(at + 24, true) : 0;
      if (count && count <= Math.floor((size - 28) / stride)) {
        const end = at + 28 + (count - 1) * stride;
        state.x = small ? view.getInt16(end, true) : view.getInt32(end, true);
        state.y = small ? view.getInt16(end + 2, true) : view.getInt32(end + 4, true);
        state.known = true;
      } else state.known = false;
    } else if ([35, 36, 41, 55, 56, 92, 83, 96, 97, 108].includes(type)) {
      // These can change CP or its coordinate space; wait for an explicit point.
      state.known = false;
    } else if (type === 33) stack.push({ ...state });
    else if (type === 34 && size >= 12) {
      const level = view.getInt32(at + 8, true);
      const index = level < 0 ? stack.length + level : level - 1;
      if (index >= 0 && index < stack.length) {
        state = stack[index];
        stack.length = index;
      }
    }
    if (type === 84 && state.align & 1) {
      const count = size >= 76 ? view.getUint32(at + 44, true) : 0;
      const offDx = size >= 76 ? view.getUint32(at + 72, true) : 0;
      const pdy = size >= 76 && (view.getUint32(at + 52, true) & 8192) !== 0;
      const validDx =
        !offDx || (offDx >= 76 && offDx <= size && count <= Math.floor((size - offDx) / 4));
      const x = size >= 76 ? view.getInt32(at + 36, true) + state.x : NaN;
      const y = size >= 76 ? view.getInt32(at + 40, true) + state.y : NaN;
      let dx = 0;
      if (validDx && offDx && !pdy)
        for (let i = 0; i < count; i++) dx += view.getInt32(at + offDx + i * 4, true);
      if (
        state.known &&
        state.horizontalFont &&
        validDx &&
        !pdy &&
        int32(x) &&
        int32(y) &&
        int32(state.x + dx)
      ) {
        const call = original.slice();
        const callView = new DataView(call.buffer);
        callView.setUint32(72, 0, true);
        callView.setInt32(36, x, true);
        callView.setInt32(40, y, true);
        output.push(intRecord(33), intRecord(22, state.align & ~1), call, intRecord(34, -1));
        state.x += dx;
        output.push(intRecord(27, state.x, state.y));
        changed = true;
        continue;
      }
      state.known = false;
    }
    if (type === 84 && !(state.align & 1) && state.horizontalFont && size >= 76) {
      const count = view.getUint32(at + 44, true),
        offDx = view.getUint32(at + 72, true);
      if (
        !(view.getUint32(at + 52, true) & ~6) &&
        offDx >= 76 &&
        offDx <= size &&
        count <= Math.floor((size - offDx) / 4)
      ) {
        const natural = original.slice();
        new DataView(natural.buffer).setUint32(72, 0, true);
        output.push(natural);
        changed = true;
        continue;
      }
    }
    output.push(original);
  }
  if (!changed) return data;
  const result = new Uint8Array(output.reduce((sum, bytes) => sum + bytes.length, 0));
  let offset = 0;
  for (const bytes of output) {
    result.set(bytes, offset);
    offset += bytes.length;
  }
  const header = new DataView(result.buffer);
  header.setUint32(48, result.length, true);
  header.setUint32(52, output.length, true);
  return result;
}

/**
 * Express Office's font-cell placement as explicit alphabetic-baseline calls.
 * The source bytes, glyphs, advances and clipping rectangles remain unchanged.
 * Unknown faces, cell-height requests and implicit CP advances retain GDI playback.
 */
export function normalizeEmfTextPositions(
  data: Uint8Array,
  faces: readonly EmfFontMetrics[],
): Uint8Array {
  const list = records(data);
  if (!list || !faces.length) return data;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const fonts = new Map<number, LogicalFont>(),
    stack: State[] = [],
    output: Uint8Array[] = [];
  let state: State = { align: 0, x: 0, y: 0 },
    changed = false;
  for (const record of list) {
    const { type, offset: at, size } = record;
    const original = data.subarray(at, at + size);
    if (type === 82) {
      const font = logicalFont(v, record);
      if (font) fonts.set(v.getUint32(at + 8, true), font);
    } else if (type === 37 && size >= 12) {
      const handle = v.getUint32(at + 8, true);
      const font = fonts.get(handle);
      if (font) state.font = font;
      else if (handle >= 0x80000000 && [10, 11, 12, 13, 14, 16, 17].includes(handle - 0x80000000))
        state.font = undefined;
    } else if ([38, 39, 40, 49, 93, 94, 95].includes(type) && size >= 12) {
      fonts.delete(v.getUint32(at + 8, true));
    } else if (type === 22 && size >= 12) state.align = v.getUint32(at + 8, true);
    else if ((type === 27 || type === 54) && size >= 16) {
      state.x = v.getInt32(at + 8, true);
      state.y = v.getInt32(at + 12, true);
    } else if (type === 33) stack.push({ ...state });
    else if (type === 34 && size >= 12) {
      const level = v.getInt32(at + 8, true),
        index = level < 0 ? stack.length + level : level - 1;
      if (index >= 0 && index < stack.length) {
        state = stack[index];
        stack.length = index;
      }
    }
    if (type === 84 && size >= 76 && state.font && state.font.height < 0) {
      const font = state.font,
        key = font.family.toLowerCase();
      const matching = faces.filter((face) =>
        [face.family, ...face.metadata.families].some((name) => name.toLowerCase() === key),
      );
      const distance = (face: EmfFontMetrics) =>
        Math.abs(face.metadata.weight - font.weight) +
        (face.metadata.italic === font.italic ? 0 : 10000);
      const face = matching.reduce<EmfFontMetrics | undefined>(
        (best, value) => (!best || distance(value) < distance(best) ? value : best),
        undefined,
      );
      const count = v.getUint32(at + 44, true),
        offDx = v.getUint32(at + 72, true);
      const pdy = (v.getUint32(at + 52, true) & 8192) !== 0,
        stride = pdy ? 8 : 4;
      const hasAdvance =
        offDx >= 76 && offDx <= size && count <= Math.floor((size - offDx) / stride);
      const updateCp = (state.align & 1) !== 0;
      if (face && (!updateCp || hasAdvance)) {
        const metrics = face.metadata,
          height = -font.height;
        const leading = (metrics.lineGap * height) / metrics.unitsPerEm;
        const top = ((metrics.ascent + metrics.lineGap) * height) / metrics.unitsPerEm;
        const vertical = state.align & 24;
        const down = vertical === 24 ? leading : vertical === 8 ? top - height : top;
        const angle = (font.escapement * Math.PI) / 1800;
        const x = updateCp ? state.x : v.getInt32(at + 36, true),
          y = updateCp ? state.y : v.getInt32(at + 40, true);
        const call = original.slice(),
          callView = new DataView(call.buffer);
        callView.setInt32(36, Math.round(x - down * Math.sin(angle)), true);
        callView.setInt32(40, Math.round(y + down * Math.cos(angle)), true);
        output.push(
          intRecord(33),
          intRecord(22, (state.align & ~25) | 24),
          call,
          intRecord(34, -1),
        );
        changed = true;
        if (updateCp) {
          let dx = 0,
            dy = 0;
          for (let i = 0; i < count; i++) {
            dx += v.getInt32(at + offDx + i * stride, true);
            if (pdy) dy += v.getInt32(at + offDx + i * stride + 4, true);
          }
          const horizontal = state.align & 6;
          dx = horizontal === 6 ? 0 : horizontal === 2 ? -dx : dx;
          if (horizontal === 6) dy = 0;
          state.x = Math.round(x + dx * Math.cos(angle) - dy * Math.sin(angle));
          state.y = Math.round(y + dx * Math.sin(angle) + dy * Math.cos(angle));
          output.push(intRecord(27, state.x, state.y));
        }
        continue;
      }
    }
    output.push(original);
  }
  if (!changed) return data;
  const bytes = new Uint8Array(output.reduce((sum, value) => sum + value.length, 0));
  let offset = 0;
  for (const value of output) {
    bytes.set(value, offset);
    offset += value.length;
  }
  const header = new DataView(bytes.buffer);
  header.setUint32(48, bytes.length, true);
  header.setUint32(52, output.length, true);
  return bytes;
}

/** Translate the physical EMF frame into the decoder's ink-relative coordinates. */
export function getEmfFrameViewBox(
  data: Uint8Array,
): { left: number; top: number; width: number; height: number } | undefined {
  if (data.length < 88) return;
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (v.getUint32(40, true) !== 0x464d4520) return;
  const micros =
    v.getUint32(4, true) >= 108 &&
    data.length >= 108 &&
    v.getInt32(100, true) > 0 &&
    v.getInt32(104, true) > 0;
  const mmX = micros ? v.getInt32(100, true) / 1000 : v.getInt32(80, true);
  const mmY = micros ? v.getInt32(104, true) / 1000 : v.getInt32(84, true);
  const sx = v.getInt32(72, true) / (mmX * 100),
    sy = v.getInt32(76, true) / (mmY * 100);
  const left = v.getInt32(24, true) * sx - v.getInt32(8, true),
    top = v.getInt32(28, true) * sy - v.getInt32(12, true);
  const width = (v.getInt32(32, true) - v.getInt32(24, true)) * sx,
    height = (v.getInt32(36, true) - v.getInt32(28, true)) * sy;
  if (
    ![left, top, width, height].every(Number.isFinite) ||
    sx <= 0 ||
    sy <= 0 ||
    width <= 0 ||
    height <= 0
  )
    return;
  return { left, top, width, height };
}

interface TextTree {
  attrs: Record<string, string | number>;
  text?: string;
  children?: TextTree[];
}
export function normalizeSvgTextCoordinates(node: TextTree): void {
  if (node.text) {
    const indices: number[] = [];
    for (let i = 0; i < node.text.length; ) {
      indices.push(i);
      i += String.fromCodePoint(node.text.codePointAt(i)!).length;
    }
    if (indices.length < node.text.length)
      for (const attr of ['x', 'y']) {
        const values = String(node.attrs[attr] ?? '')
          .trim()
          .split(/[ ,]+/u);
        if (values.length === node.text.length)
          node.attrs[attr] = indices.map((index) => values[index]).join(' ');
      }
  }
  for (const child of node.children ?? []) normalizeSvgTextCoordinates(child);
}

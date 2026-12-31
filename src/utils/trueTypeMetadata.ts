/** The font metrics needed to place EMF text in Office's native text cells. */
export interface TrueTypeMetadata {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  lineGap: number;
  families: string[];
  weight: number;
  italic: boolean;
  /** Declared glyph slant, independent of the font's style-selection flags. */
  italicAngle?: number;
  windowsAscent: number;
  windowsDescent: number;
  /** Variable fonts retain browser text layout and paint. */
  variable?: boolean;
}

/** Read bounded sfnt metadata without modifying or interpreting glyph programs. */
export function readTrueTypeMetadata(bytes: Uint8Array): TrueTypeMetadata | undefined {
  if (bytes.byteLength < 12 || bytes.byteLength > 16 * 1024 * 1024) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x00010000) return;
  const count = view.getUint16(4);
  if (!count || count > 256 || 12 + count * 16 > bytes.byteLength) return;
  const tables = new Map<string, DataView>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    const offset = view.getUint32(at + 8),
      length = view.getUint32(at + 12);
    if (offset > bytes.byteLength || length > bytes.byteLength - offset) return;
    tables.set(tag, new DataView(bytes.buffer, bytes.byteOffset + offset, length));
  }
  const head = tables.get('head'),
    hhea = tables.get('hhea'),
    os2 = tables.get('OS/2');
  if (!head || head.byteLength < 54 || !hhea || hhea.byteLength < 10 || !os2 || os2.byteLength < 78)
    return;
  const unitsPerEm = head.getUint16(18);
  if (unitsPerEm < 16 || unitsPerEm > 16384) return;
  const flags = os2.getUint16(62),
    useTypographic = (flags & 0x80) !== 0;
  const families: string[] = [];
  const names = tables.get('name');
  if (names && names.byteLength >= 6) {
    const nameCount = names.getUint16(2),
      stringsAt = names.getUint16(4);
    if (nameCount <= 1024 && 6 + nameCount * 12 <= names.byteLength) {
      for (const id of [1, 16, 4]) {
        for (let i = 0; i < nameCount; i++) {
          const at = 6 + i * 12;
          if (names.getUint16(at + 6) !== id) continue;
          const platform = names.getUint16(at),
            length = names.getUint16(at + 8);
          const offset = stringsAt + names.getUint16(at + 10);
          if (length > 512 || offset > names.byteLength || length > names.byteLength - offset)
            continue;
          let family = '';
          if (platform === 0 || platform === 3) {
            if (length % 2) continue;
            for (let j = 0; j < length; j += 2)
              family += String.fromCharCode(names.getUint16(offset + j));
          } else if (platform === 1) {
            for (let j = 0; j < length; j++) {
              const code = names.getUint8(offset + j);
              if (code > 127) {
                family = '';
                break;
              }
              family += String.fromCharCode(code);
            }
          }
          family = family.replace(/\0/gu, '').trim();
          if (family && !families.some((value) => value.toLowerCase() === family.toLowerCase()))
            families.push(family);
        }
      }
    }
  }
  const post = tables.get('post');
  const angle = post && post.byteLength >= 8 ? post.getInt32(4) / 65536 : undefined;
  return {
    unitsPerEm,
    ascent: useTypographic ? os2.getInt16(68) : hhea.getInt16(4),
    descent: useTypographic ? os2.getInt16(70) : hhea.getInt16(6),
    lineGap: useTypographic ? os2.getInt16(72) : hhea.getInt16(8),
    families,
    weight: os2.getUint16(4) || 400,
    italic: (flags & 1) !== 0 || (head.getUint16(44) & 2) !== 0,
    italicAngle: angle !== undefined && Math.abs(angle) <= 90 ? angle : undefined,
    windowsAscent: os2.getUint16(74),
    windowsDescent: os2.getUint16(76),
    ...(tables.has('fvar') ? { variable: true } : {}),
  };
}

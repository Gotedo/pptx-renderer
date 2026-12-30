export type FontGlyphCoverage = (codePoint: number) => boolean | undefined;

/** Read one Unicode cmap (formats 4/12). Unknown input never proves a glyph missing. */
export function readFontGlyphCoverage(bytes: Uint8Array): FontGlyphCoverage | undefined {
  if (bytes.length < 12 || bytes.length > 16 * 1024 * 1024) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (![0x10000, 0x4f54544f].includes(view.getUint32(0))) return;
  const count = view.getUint16(4),
    directoryEnd = 12 + count * 16;
  if (!count || count > 256 || directoryEnd > bytes.length) return;
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    const offset = view.getUint32(at + 8),
      length = view.getUint32(at + 12);
    if (
      tables.has(tag) ||
      offset < directoryEnd ||
      offset > bytes.length ||
      length > bytes.length - offset
    )
      return;
    tables.set(tag, bytes.subarray(offset, offset + length));
  }
  const cmap = tables.get('cmap'),
    maxp = tables.get('maxp');
  if (!cmap || cmap.length < 4 || !maxp || maxp.length < 6) return;
  const glyphs = new DataView(maxp.buffer, maxp.byteOffset, maxp.byteLength).getUint16(4);
  const map = new DataView(cmap.buffer, cmap.byteOffset, cmap.byteLength);
  const maps = map.getUint16(2);
  if (!glyphs || map.getUint16(0) !== 0 || !maps || maps > 256 || 4 + maps * 8 > cmap.length)
    return;
  let selected: { offset: number; format: number; rank: number } | undefined;
  for (let i = 0; i < maps; i++) {
    const at = 4 + i * 8,
      platform = map.getUint16(at),
      encoding = map.getUint16(at + 2);
    if (!(platform === 0 && encoding <= 4) && !(platform === 3 && [1, 10].includes(encoding)))
      continue;
    const offset = map.getUint32(at + 4);
    if (offset < 4 + maps * 8 || offset > cmap.length - 2) return;
    const format = map.getUint16(offset);
    if (format !== 4 && format !== 12) continue;
    const rank = (format === 12 ? 2 : 0) + (platform === 3 ? 1 : 0);
    if (!selected || rank > selected.rank) selected = { offset, format, rank };
  }
  if (!selected) return;
  const { offset, format } = selected;
  if (offset > cmap.length - 16) return;
  const length = format === 12 ? map.getUint32(offset + 4) : map.getUint16(offset + 2);
  if (length < 16 || length > cmap.length - offset || length > 1024 * 1024) return;
  // Own the selected map: caller mutation/disposal must not change a coverage decision.
  const data = cmap.slice(offset, offset + length),
    v = new DataView(data.buffer);
  const ranges: { start: number; end: number; glyph: number; delta?: number }[] = [];
  if (format === 12) {
    const groups = v.getUint32(12);
    if (groups > 65536 || 16 + groups * 12 > length) return;
    for (let i = 0; i < groups; i++) {
      const at = 16 + i * 12,
        start = v.getUint32(at),
        end = v.getUint32(at + 4),
        glyph = v.getUint32(at + 8);
      if (
        start > end ||
        end > 0x10ffff ||
        start <= (ranges[ranges.length - 1]?.end ?? -1) ||
        glyph + end - start >= glyphs
      )
        return;
      ranges.push({ start, end, glyph });
    }
  } else {
    const twice = v.getUint16(6),
      segments = twice / 2,
      arrayStart = 16 + segments * 8;
    if (!twice || twice % 2 || arrayStart > length) return;
    for (let i = 0; i < segments; i++) {
      const start = v.getUint16(16 + segments * 2 + i * 2),
        end = v.getUint16(14 + i * 2);
      const delta = v.getInt16(16 + segments * 4 + i * 2),
        word = 16 + segments * 6 + i * 2;
      const relative = v.getUint16(word),
        glyph = relative ? word + relative : 0;
      if (
        start > end ||
        start <= (ranges[ranges.length - 1]?.end ?? -1) ||
        (relative && (relative % 2 || glyph < arrayStart || glyph + (end - start + 1) * 2 > length))
      )
        return;
      ranges.push({ start, end, glyph, delta });
    }
    if (ranges[ranges.length - 1]?.start !== 0xffff || ranges[ranges.length - 1]?.end !== 0xffff)
      return;
  }
  return (cp) => {
    if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return;
    let low = 0,
      high = ranges.length - 1;
    while (low <= high) {
      const mid = (low + high) >>> 1,
        range = ranges[mid];
      if (cp < range.start) high = mid - 1;
      else if (cp > range.end) low = mid + 1;
      else {
        let glyph = range.glyph;
        if (format === 12) glyph += cp - range.start;
        else {
          glyph = glyph ? v.getUint16(glyph + (cp - range.start) * 2) : cp;
          if (!range.glyph || glyph) glyph = (glyph + range.delta!) & 0xffff;
        }
        return glyph < glyphs ? glyph !== 0 : undefined;
      }
    }
    return false;
  };
}

/** Native DrawingML uses eighth-point horizontal advance cells. Keep the font
 * shaper, glyph programs, kerning and bearings intact; change only hmtx advances.
 * Unsupported containers and variable fonts retain their original metrics. */
export function roundFontAdvances(bytes: Uint8Array, points: number): Uint8Array {
  if (
    !Number.isFinite(points) ||
    points < 1 ||
    points > 512 ||
    bytes.length < 12 ||
    bytes.length > 16 * 1024 * 1024
  )
    return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(0);
  if (version !== 0x10000 && version !== 0x4f54544f) return bytes;
  const count = view.getUint16(4),
    directoryEnd = 12 + count * 16;
  if (!count || count > 256 || directoryEnd > bytes.length) return bytes;
  const tables = new Map<string, { entry: number; offset: number; length: number }>();
  for (let i = 0; i < count; i++) {
    const entry = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(entry, entry + 4));
    const offset = view.getUint32(entry + 8),
      length = view.getUint32(entry + 12);
    if (
      tables.has(tag) ||
      offset < directoryEnd ||
      offset > bytes.length ||
      length > bytes.length - offset
    )
      return bytes;
    tables.set(tag, { entry, offset, length });
  }
  if (tables.has('fvar')) return bytes;
  const regions = [...tables.values()].filter((t) => t.length).sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < regions.length; i++) {
    if (regions[i].offset < regions[i - 1].offset + regions[i - 1].length) return bytes;
  }
  const head = tables.get('head'),
    hhea = tables.get('hhea'),
    hmtx = tables.get('hmtx'),
    maxp = tables.get('maxp');
  if (!head || head.length < 54 || !hhea || hhea.length < 36 || !hmtx || !maxp || maxp.length < 6)
    return bytes;
  const units = view.getUint16(head.offset + 18),
    metrics = view.getUint16(hhea.offset + 34),
    glyphs = view.getUint16(maxp.offset + 4);
  if (
    units < 16 ||
    units > 16384 ||
    !metrics ||
    !glyphs ||
    metrics > glyphs ||
    metrics * 4 + (glyphs - metrics) * 2 > hmtx.length
  )
    return bytes;
  const advances: number[] = [];
  let changed = false;
  for (let i = 0; i < metrics; i++) {
    const original = view.getUint16(hmtx.offset + i * 4);
    const target = Math.round((original * points * 8) / units) / 8;
    const rounded = Math.round((target * units) / points);
    if (rounded < 0 || rounded > 65535) return bytes;
    advances.push(rounded);
    changed ||= rounded !== original;
  }
  if (!changed) return bytes;
  const result = bytes.slice(),
    output = new DataView(result.buffer);
  for (let i = 0; i < metrics; i++) output.setUint16(hmtx.offset + i * 4, advances[i]);
  const checksum = (offset: number, length: number): number => {
    let sum = 0;
    const end = offset + length;
    const byte = (at: number) => (at < end ? (result[at] ?? 0) : 0);
    for (let at = offset; at < offset + length; at += 4) {
      const word =
        (byte(at) * 0x1000000 + byte(at + 1) * 0x10000 + byte(at + 2) * 0x100 + byte(at + 3)) >>> 0;
      sum = (sum + word) >>> 0;
    }
    return sum;
  };
  output.setUint32(head.offset + 8, 0);
  output.setUint32(hmtx.entry + 4, checksum(hmtx.offset, hmtx.length));
  output.setUint32(head.entry + 4, checksum(head.offset, head.length));
  output.setUint32(head.offset + 8, (0xb1b0afba - checksum(0, result.length)) >>> 0);
  return result;
}

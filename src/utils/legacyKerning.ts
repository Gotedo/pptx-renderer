/** Encode legacy horizontal kerning in GPOS for browser font shapers.
 * Only an empty GPOS plus identical duplicate pairs in one horizontal kern
 * subtable qualifies. Valid and conflicting positioning data stays untouched.
 * Glyphs, advances, hints and every other table remain byte-for-byte intact.
 */
export function prepareLegacyKerning(bytes: Uint8Array): Uint8Array {
  const maxBytes = 16 * 1024 * 1024;
  if (bytes.length < 12 || bytes.length > maxBytes) return bytes;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (v.getUint32(0) !== 0x10000) return bytes;
  const count = v.getUint16(4);
  if (!count || count > 256 || 12 + count * 16 > bytes.length) return bytes;
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    const offset = v.getUint32(at + 8),
      length = v.getUint32(at + 12);
    if (
      tables.has(tag) ||
      offset < 12 + count * 16 ||
      offset > bytes.length ||
      length > bytes.length - offset
    )
      return bytes;
    tables.set(tag, bytes.subarray(offset, offset + length));
  }
  const gpos = tables.get('GPOS'),
    kern = tables.get('kern'),
    head = tables.get('head');
  if (!gpos || gpos.length < 10 || !kern || kern.length < 18 || !head || head.length < 54)
    return bytes;
  const g = new DataView(gpos.buffer, gpos.byteOffset, gpos.byteLength);
  if (g.getUint32(0) !== 0x10000) return bytes;
  // An existing positioning feature must always keep its authored precedence.
  for (const at of [6, 8]) {
    const offset = g.getUint16(at);
    if (offset < 10 || offset > gpos.length - 2 || g.getUint16(offset) !== 0) return bytes;
  }
  const scriptOffset = g.getUint16(4);
  if (scriptOffset < 10 || scriptOffset > gpos.length - 2) return bytes;
  const scriptCount = g.getUint16(scriptOffset);
  if (scriptCount > 128 || scriptOffset + 2 + scriptCount * 6 > gpos.length) return bytes;
  for (let i = 0; i < scriptCount; i++) {
    const offset = scriptOffset + g.getUint16(scriptOffset + 2 + i * 6 + 4);
    if (offset > gpos.length - 4) return bytes;
    const languages = g.getUint16(offset + 2),
      defaultLanguage = g.getUint16(offset);
    if (languages > 128 || offset + 4 + languages * 6 > gpos.length) return bytes;
    const langOffsets = defaultLanguage ? [offset + defaultLanguage] : [];
    for (let j = 0; j < languages; j++)
      langOffsets.push(offset + g.getUint16(offset + 4 + j * 6 + 4));
    for (const lang of langOffsets) {
      if (lang > gpos.length - 6 || g.getUint16(lang + 2) !== 0xffff || g.getUint16(lang + 4) !== 0)
        return bytes;
    }
  }
  const k = new DataView(kern.buffer, kern.byteOffset, kern.byteLength);
  // Preserve vertical, cross-stream, minimum, override and multi-subtable fonts.
  if (k.getUint16(0) !== 0 || k.getUint16(2) !== 1 || k.getUint16(4) !== 0 || k.getUint16(8) !== 1)
    return bytes;
  const subLength = k.getUint16(6),
    pairCount = k.getUint16(10);
  if (
    !pairCount ||
    pairCount > 8192 ||
    subLength < 14 + pairCount * 6 ||
    subLength > kern.length - 4
  )
    return bytes;
  const groups = new Map<number, { right: number; value: number }[]>();
  let previous = -1;
  let previousValue = 0;
  let duplicate = false;
  let uniquePairs = 0;
  for (let i = 0; i < pairCount; i++) {
    const at = 18 + i * 6;
    if (at > kern.length - 6) return bytes;
    const left = k.getUint16(at),
      right = k.getUint16(at + 2),
      key = left * 65536 + right;
    const value = k.getInt16(at + 4);
    if (key < previous) return bytes;
    if (key === previous) {
      if (value !== previousValue) return bytes;
      duplicate = true;
      continue;
    }
    previous = key;
    previousValue = value;
    uniquePairs++;
    const pairs = groups.get(left) ?? [];
    pairs.push({ right, value });
    groups.set(left, pairs);
  }
  if (!duplicate) return bytes;
  const leftGlyphs = [...groups.keys()];
  const coverageOffset = 10 + groups.size * 2 + groups.size * 2 + uniquePairs * 4;
  const pairLength = coverageOffset + 4 + groups.size * 2;
  if (pairLength > 65535) return bytes;
  // Header, DFLT script/default language, kern feature, one pair-position lookup.
  const positioning = new Uint8Array(56 + pairLength),
    p = new DataView(positioning.buffer);
  const u16 = (offset: number, value: number) => p.setUint16(offset, value);
  const tag = (offset: number, text: string) =>
    [...text].forEach((c, i) => (positioning[offset + i] = c.charCodeAt(0)));
  p.setUint32(0, 0x10000);
  u16(4, 10);
  u16(6, 30);
  u16(8, 44);
  u16(10, 1);
  tag(12, 'DFLT');
  u16(16, 8);
  u16(18, 4);
  u16(20, 0);
  u16(22, 0);
  u16(24, 0xffff);
  u16(26, 1);
  u16(28, 0);
  u16(30, 1);
  tag(32, 'kern');
  u16(36, 8);
  u16(38, 0);
  u16(40, 1);
  u16(42, 0);
  u16(44, 1);
  u16(46, 4);
  u16(48, 2);
  u16(50, 0);
  u16(52, 1);
  u16(54, 8);
  const base = 56;
  u16(base, 1);
  u16(base + 2, coverageOffset);
  u16(base + 4, 4);
  u16(base + 6, 0);
  u16(base + 8, groups.size);
  let cursor = 10 + groups.size * 2;
  leftGlyphs.forEach((left, index) => {
    u16(base + 10 + index * 2, cursor);
    const pairs = groups.get(left)!;
    u16(base + cursor, pairs.length);
    cursor += 2;
    for (const pair of pairs) {
      u16(base + cursor, pair.right);
      p.setInt16(base + cursor + 2, pair.value);
      cursor += 4;
    }
  });
  u16(base + coverageOffset, 1);
  u16(base + coverageOffset + 2, groups.size);
  leftGlyphs.forEach((left, index) => u16(base + coverageOffset + 4 + index * 2, left));
  tables.set('GPOS', positioning);
  // Repack aligned tables and update only the sfnt directory and head checksum.
  const align = (n: number) => Math.ceil(n / 4) * 4;
  const size =
    12 + count * 16 + [...tables.values()].reduce((sum, data) => sum + align(data.length), 0);
  if (size > maxBytes) return bytes;
  const result = new Uint8Array(size),
    r = new DataView(result.buffer);
  result.set(bytes.subarray(0, 12));
  const searchRange = 2 ** Math.floor(Math.log2(count)) * 16;
  r.setUint16(6, searchRange);
  r.setUint16(8, Math.log2(searchRange / 16));
  r.setUint16(10, count * 16 - searchRange);
  let cursorOut = 12 + count * 16,
    headOffset = 0,
    index = 0;
  const checksum = (data: Uint8Array): number => {
    let sum = 0;
    for (let at = 0; at < data.length; at += 4) {
      const word =
        ((data[at] ?? 0) * 0x1000000 +
          (data[at + 1] ?? 0) * 0x10000 +
          (data[at + 2] ?? 0) * 0x100 +
          (data[at + 3] ?? 0)) >>>
        0;
      sum = (sum + word) >>> 0;
    }
    return sum;
  };
  for (const [name, data] of tables) {
    const at = 12 + index++ * 16;
    [...name].forEach((c, i) => (result[at + i] = c.charCodeAt(0)));
    r.setUint32(at + 8, cursorOut);
    r.setUint32(at + 12, data.length);
    result.set(data, cursorOut);
    if (name === 'head') {
      headOffset = cursorOut;
      r.setUint32(cursorOut + 8, 0);
    }
    r.setUint32(at + 4, checksum(result.subarray(cursorOut, cursorOut + data.length)));
    cursorOut += align(data.length);
  }
  r.setUint32(headOffset + 8, (0xb1b0afba - checksum(result)) >>> 0);
  return result;
}

/** PowerPoint's additional italic for an intrinsic-italic face registered as
 * normal uses an 87/256 shear. Composite wrappers retain original outlines,
 * instructions, shaping glyph IDs and horizontal metrics. This is deliberately
 * limited to static, horizontal TrueType fonts. Unsupported inputs stay intact.
 * Composite layout: https://learn.microsoft.com/typography/opentype/spec/glyf */
export function addIntrinsicItalicShear(bytes: Uint8Array): Uint8Array {
  return wrapFontGlyphs(bytes);
}

/** Vertical scale and origin of native synthetic-bold paint, separate from its
 * stroke. Callers retain original paint when the font cannot be transformed. */
export function addNativeBoldTransform(bytes: Uint8Array, points: number): Uint8Array {
  if (!Number.isFinite(points) || points < 1 || points > 512) return bytes;
  return wrapFontGlyphs(bytes, points);
}

function wrapFontGlyphs(bytes: Uint8Array, boldPoints?: number): Uint8Array {
  const limit = 16 * 1024 * 1024;
  if (bytes.length < 12 || bytes.length > limit) return bytes;
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (input.getUint32(0) !== 0x10000) return bytes;
  const count = input.getUint16(4),
    directoryEnd = 12 + count * 16;
  if (!count || count > 256 || directoryEnd > bytes.length) return bytes;
  const regions: { tag: string; offset: number; length: number }[] = [];
  const tags = new Set<string>();
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16,
      tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    const offset = input.getUint32(at + 8),
      length = input.getUint32(at + 12);
    if (
      tags.has(tag) ||
      offset < directoryEnd ||
      offset > bytes.length ||
      length > bytes.length - offset
    )
      return bytes;
    regions.push({ tag, offset, length });
    tags.add(tag);
  }
  const occupied = regions.filter((r) => r.length).sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < occupied.length; i++)
    if (occupied[i].offset < occupied[i - 1].offset + occupied[i - 1].length) return bytes;
  const tables = new Map(
    regions.map(({ tag, offset, length }) => [tag, bytes.slice(offset, offset + length)]),
  );
  if (
    [
      'fvar',
      'gvar',
      'CFF ',
      'CFF2',
      'vmtx',
      'vhea',
      'COLR',
      'CBDT',
      'CBLC',
      'EBDT',
      'EBLC',
      'EBSC',
      'sbix',
      'SVG ',
    ].some((t) => tables.has(t))
  )
    return bytes;
  const headBytes = tables.get('head'),
    maxpBytes = tables.get('maxp'),
    hheaBytes = tables.get('hhea'),
    hmtxBytes = tables.get('hmtx'),
    locaBytes = tables.get('loca'),
    glyfBytes = tables.get('glyf'),
    os2Bytes = tables.get('OS/2');
  if (
    !headBytes ||
    headBytes.length < 54 ||
    !maxpBytes ||
    maxpBytes.length < 32 ||
    !hheaBytes ||
    hheaBytes.length < 36 ||
    !hmtxBytes ||
    !locaBytes ||
    !glyfBytes ||
    !os2Bytes ||
    os2Bytes.length < 64
  )
    return bytes;
  const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const head = view(headBytes),
    maxp = view(maxpBytes),
    hhea = view(hheaBytes),
    hmtx = view(hmtxBytes),
    loca = view(locaBytes);
  const glyphCount = maxp.getUint16(4),
    metrics = hhea.getUint16(34),
    format = head.getInt16(50);
  if (
    head.getUint16(18) < 16 ||
    head.getUint16(18) > 16384 ||
    maxp.getUint32(0) !== 0x10000 ||
    !glyphCount ||
    glyphCount > 32767 ||
    !metrics ||
    metrics > glyphCount ||
    metrics * 4 + (glyphCount - metrics) * 2 > hmtxBytes.length ||
    (format !== 0 && format !== 1) ||
    (glyphCount + 1) * (format === 1 ? 4 : 2) > locaBytes.length
  )
    return bytes;
  // Native bold paints a .02*fontPx+.16px stroke with a 50/51 vertical
  // transform. Its half-stroke origin shift is expressed in font units here.
  // F2Dot14 stores the nearest representable scale, preserving child programs.
  const bold = boldPoints !== undefined;
  const fontPx = bold ? (boldPoints * 4) / 3 : 0;
  const shift = bold
    ? Math.round((((fontPx * 0.02 + 0.16) / 2) * (50 / 51) * head.getUint16(18)) / fontPx)
    : 0;
  const offsets = Array.from({ length: glyphCount + 1 }, (_, i) =>
    format === 1 ? loca.getUint32(i * 4) : loca.getUint16(i * 2) * 2,
  );
  if (
    offsets[0] !== 0 ||
    offsets.some((o, i) => o > glyfBytes.length || (i > 0 && o < offsets[i - 1]))
  )
    return bytes;
  const originals: Uint8Array[] = [],
    wrappers: Uint8Array[] = [],
    children: number[][] = [];
  const bounds: number[][] = [];
  for (let i = 0; i < glyphCount; i++) {
    const glyph = glyfBytes.slice(offsets[i], offsets[i + 1]);
    originals.push(glyph);
    children.push([]);
    if (!glyph.length) {
      wrappers.push(new Uint8Array());
      bounds.push([0, 0, 0, 0]);
      continue;
    }
    if (glyph.length < 10) return bytes;
    const g = view(glyph),
      contours = g.getInt16(0),
      box = [g.getInt16(2), g.getInt16(4), g.getInt16(6), g.getInt16(8)];
    if (contours < -1 || box[0] > box[2] || box[1] > box[3]) return bytes;
    if (contours === -1) {
      let at = 10,
        flags = 0;
      do {
        if (at + 4 > glyph.length) return bytes;
        flags = g.getUint16(at);
        const child = g.getUint16(at + 2);
        if (
          child >= glyphCount ||
          flags & 0xe000 ||
          [8, 64, 128].filter((b) => flags & b).length > 1
        )
          return bytes;
        children[i].push(child);
        g.setUint16(at + 2, child + glyphCount);
        at += 4 + (flags & 1 ? 4 : 2) + (flags & 128 ? 8 : flags & 64 ? 4 : flags & 8 ? 2 : 0);
        if (at > glyph.length) return bytes;
      } while (flags & 32);
      if (flags & 256 && (at + 2 > glyph.length || at + 2 + g.getUint16(at) > glyph.length))
        return bytes;
    }
    const left = bold ? box[0] : Math.floor(box[0] + (box[1] * 87) / 256),
      right = bold ? box[2] : Math.ceil(box[2] + (box[3] * 87) / 256),
      bottom = bold ? Math.floor((box[1] * 16063) / 16384 + shift) : box[1],
      top = bold ? Math.ceil((box[3] * 16063) / 16384 + shift) : box[3];
    if ([left, right, bottom, top, shift].some((n) => n < -32768 || n > 32767)) return bytes;
    const wrapper = new Uint8Array(26),
      w = view(wrapper);
    w.setInt16(0, -1);
    [left, bottom, right, top].forEach((n, j) => w.setInt16(2 + j * 2, n));
    // Word XY arguments, a two-by-two transform and original phantom metrics.
    w.setUint16(10, 0x283);
    w.setUint16(12, i + glyphCount);
    w.setInt16(16, shift);
    (bold ? [16384, 0, 0, 16063] : [16384, 0, 5568, 16384]).forEach((n, j) =>
      w.setInt16(18 + j * 2, n),
    );
    wrappers.push(wrapper);
    bounds.push([left, bottom, right, top]);
  }
  // Validate the existing graph before adding one level of composite nesting.
  const state = new Uint8Array(glyphCount),
    depths = new Uint8Array(glyphCount);
  const depth = (i: number, nesting: number): number => {
    if (nesting >= 32 || state[i] === 1) return -1;
    if (state[i] === 2) return depths[i];
    state[i] = 1;
    let result = 0;
    for (const child of children[i]) {
      const d = depth(child, nesting + 1);
      if (d < 0) return -1;
      result = Math.max(result, d + 1);
    }
    state[i] = 2;
    depths[i] = result;
    return result;
  };
  let maxDepth = 0;
  for (let i = 0; i < glyphCount; i++) {
    const d = depth(i, 0);
    if (d < 0 || d >= 31) return bytes;
    maxDepth = Math.max(maxDepth, d);
  }
  const all = [...wrappers, ...originals],
    aligned = (n: number) => Math.ceil(n / 4) * 4;
  // Even alignment preserves source glyph padding while supporting long loca.
  const glyphLength = all.reduce((s, g) => s + Math.ceil(g.length / 2) * 2, 0);
  if (glyphLength > limit) return bytes;
  const newGlyf = new Uint8Array(glyphLength),
    newLoca = new Uint8Array((all.length + 1) * 4),
    l = view(newLoca);
  let offset = 0;
  all.forEach((g, i) => {
    l.setUint32(i * 4, offset);
    newGlyf.set(g, offset);
    offset += Math.ceil(g.length / 2) * 2;
  });
  l.setUint32(all.length * 4, offset);
  const newHmtx = new Uint8Array(glyphCount * 8),
    hm = view(newHmtx);
  let minLSB = 32767,
    minRSB = 32767,
    maxExtent = -32768;
  for (let i = 0; i < glyphCount * 2; i++) {
    const original = i % glyphCount,
      advance = hmtx.getUint16(Math.min(original, metrics - 1) * 4),
      bearing = hmtx.getInt16(
        original < metrics ? original * 4 + 2 : metrics * 4 + (original - metrics) * 2,
      );
    hm.setUint16(i * 4, advance);
    hm.setInt16(i * 4 + 2, bearing);
    const b =
      i < glyphCount
        ? bounds[i]
        : originals[original].length
          ? [view(originals[original]).getInt16(2), 0, view(originals[original]).getInt16(6), 0]
          : [0, 0, 0, 0];
    const width = b[2] - b[0];
    minLSB = Math.min(minLSB, bearing);
    minRSB = Math.min(minRSB, advance - bearing - width);
    maxExtent = Math.max(maxExtent, bearing + width);
  }
  if (minRSB < -32768 || maxExtent > 32767) return bytes;
  hhea.setUint16(34, glyphCount * 2);
  hhea.setInt16(12, minLSB);
  hhea.setInt16(14, minRSB);
  hhea.setInt16(16, maxExtent);
  maxp.setUint16(4, glyphCount * 2);
  maxp.setUint16(10, Math.max(maxp.getUint16(6), maxp.getUint16(10)));
  maxp.setUint16(12, Math.max(maxp.getUint16(8), maxp.getUint16(12)));
  maxp.setUint16(28, Math.max(1, maxp.getUint16(28)));
  maxp.setUint16(30, maxDepth + 1);
  head.setUint32(8, 0);
  head.setUint16(16, head.getUint16(16) & ~2);
  if (!bold) head.setUint16(44, head.getUint16(44) | 2);
  head.setInt16(50, 1);
  const originalBox = [head.getInt16(36), head.getInt16(38), head.getInt16(40), head.getInt16(42)];
  for (const b of bounds) {
    originalBox[0] = Math.min(originalBox[0], b[0]);
    originalBox[1] = Math.min(originalBox[1], b[1]);
    originalBox[2] = Math.max(originalBox[2], b[2]);
    originalBox[3] = Math.max(originalBox[3], b[3]);
  }
  originalBox.forEach((n, i) => head.setInt16(36 + i * 2, n));
  const os2 = view(os2Bytes);
  if (!bold) os2.setUint16(62, (os2.getUint16(62) | 1) & ~64);
  const post = tables.get('post');
  if (post) {
    if (post.length < 32) return bytes;
    const p = post.slice(0, 32);
    view(p).setUint32(0, 0x30000);
    tables.set('post', p);
  }
  tables.set('glyf', newGlyf);
  tables.set('loca', newLoca);
  tables.set('hmtx', newHmtx);
  // Cached device metrics/signatures no longer describe the derived font.
  for (const tag of ['DSIG', 'hdmx', 'LTSH', 'VDMX']) tables.delete(tag);
  const size =
    12 + tables.size * 16 + [...tables.values()].reduce((s, b) => s + aligned(b.length), 0);
  if (size > limit) return bytes;
  const result = new Uint8Array(size),
    r = view(result);
  r.setUint32(0, 0x10000);
  r.setUint16(4, tables.size);
  const power = 2 ** Math.floor(Math.log2(tables.size));
  r.setUint16(6, power * 16);
  r.setUint16(8, Math.log2(power));
  r.setUint16(10, tables.size * 16 - power * 16);
  const checksum = (data: Uint8Array) => {
    let sum = 0;
    for (let i = 0; i < data.length; i += 4)
      sum =
        (sum +
          ((data[i] ?? 0) * 0x1000000 +
            (data[i + 1] ?? 0) * 0x10000 +
            (data[i + 2] ?? 0) * 0x100 +
            (data[i + 3] ?? 0))) >>>
        0;
    return sum;
  };
  let cursor = 12 + tables.size * 16,
    index = 0,
    headOffset = 0;
  for (const [tag, data] of tables) {
    const at = 12 + index++ * 16;
    [...tag].forEach((c, j) => (result[at + j] = c.charCodeAt(0)));
    r.setUint32(at + 4, checksum(data));
    r.setUint32(at + 8, cursor);
    r.setUint32(at + 12, data.length);
    result.set(data, cursor);
    if (tag === 'head') headOffset = cursor;
    cursor += aligned(data.length);
  }
  r.setUint32(headOffset + 8, (0xb1b0afba - checksum(result)) >>> 0);
  return result;
}

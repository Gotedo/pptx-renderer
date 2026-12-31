/** Synthetic sfnt metadata, without copyrighted glyphs or font programs. */
export function metricFont(
  options: {
    typo?: boolean;
    variable?: boolean;
    ascent?: number;
    gap?: number;
    underline?: { position: number; thickness: number };
  } = {},
): Uint8Array {
  const tables = [
    { tag: 'head', data: new Uint8Array(54) },
    { tag: 'hhea', data: new Uint8Array(36) },
    { tag: 'OS/2', data: new Uint8Array(96) },
    { tag: 'name', data: new Uint8Array(18 + 'Metric Test'.length * 2) },
  ];
  new DataView(tables[0].data.buffer).setUint16(18, 1000);
  const hhea = new DataView(tables[1].data.buffer);
  hhea.setInt16(4, 900);
  hhea.setInt16(6, -200);
  hhea.setInt16(8, 20);
  const os2 = new DataView(tables[2].data.buffer);
  os2.setUint16(0, 4);
  os2.setUint16(4, 400);
  os2.setUint16(62, options.typo ? 0x80 : 0x40);
  os2.setInt16(68, options.ascent ?? 800);
  os2.setInt16(70, -250);
  os2.setInt16(72, options.gap ?? 100);
  os2.setUint16(74, 1300);
  os2.setUint16(76, 500);
  const name = new DataView(tables[3].data.buffer);
  name.setUint16(2, 1);
  name.setUint16(4, 18);
  name.setUint16(6, 3);
  name.setUint16(8, 1);
  name.setUint16(10, 0x409);
  name.setUint16(12, 1);
  name.setUint16(14, 'Metric Test'.length * 2);
  [...'Metric Test'].forEach((char, i) => name.setUint16(18 + i * 2, char.charCodeAt(0)));
  if (options.underline) {
    const data = new Uint8Array(32),
      post = new DataView(data.buffer);
    post.setUint32(0, 0x00030000);
    post.setInt16(8, options.underline.position);
    post.setInt16(10, options.underline.thickness);
    tables.push({ tag: 'post', data });
  }
  if (options.variable) tables.push({ tag: 'fvar', data: new Uint8Array(16) });
  let size = 12 + tables.length * 16;
  for (const table of tables) size += Math.ceil(table.data.length / 4) * 4;
  const bytes = new Uint8Array(size),
    view = new DataView(bytes.buffer);
  view.setUint32(0, 0x10000);
  view.setUint16(4, tables.length);
  let offset = 12 + tables.length * 16;
  tables.forEach((table, i) => {
    const entry = 12 + i * 16;
    [...table.tag].forEach((char, j) => (bytes[entry + j] = char.charCodeAt(0)));
    view.setUint32(entry + 8, offset);
    view.setUint32(entry + 12, table.data.length);
    bytes.set(table.data, offset);
    offset += Math.ceil(table.data.length / 4) * 4;
  });
  return bytes;
}

export function metricEot(font: Uint8Array): Uint8Array {
  const bytes = new Uint8Array(96 + font.length),
    view = new DataView(bytes.buffer);
  view.setUint32(0, bytes.length, true);
  view.setUint32(4, font.length, true);
  view.setUint32(8, 0x10000, true);
  view.setUint16(34, 0x504c, true);
  bytes.set(font, 96);
  return bytes;
}

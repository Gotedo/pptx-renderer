import { legacyKerningFont, sfntTables } from './legacyKerningFont';

/** Own rectangular glyphs with explicit Unicode maps; no third-party fonts. */
export function coverageCmap(
  maps: { platform: number; encoding: number; data: Uint8Array }[],
): Uint8Array {
  const bytes = new Uint8Array(4 + maps.length * 8 + maps.reduce((n, m) => n + m.data.length, 0));
  const view = new DataView(bytes.buffer);
  view.setUint16(2, maps.length);
  let offset = 4 + maps.length * 8;
  maps.forEach((map, i) => {
    view.setUint16(4 + i * 8, map.platform);
    view.setUint16(6 + i * 8, map.encoding);
    view.setUint32(8 + i * 8, offset);
    bytes.set(map.data, offset);
    offset += map.data.length;
  });
  return bytes;
}

export function coverageFormat12(groups: number[][]): Uint8Array {
  const bytes = new Uint8Array(16 + groups.length * 12),
    view = new DataView(bytes.buffer);
  view.setUint16(0, 12);
  view.setUint32(4, bytes.length);
  view.setUint32(12, groups.length);
  groups.forEach((g, i) => g.forEach((v, j) => view.setUint32(16 + i * 12 + j * 4, v)));
  return bytes;
}

export function coverageFormat4(array = false): Uint8Array {
  const n = 3,
    bytes = new Uint8Array(16 + n * 8 + (array ? 6 : 0)),
    view = new DataView(bytes.buffer);
  view.setUint16(0, 4);
  view.setUint16(2, bytes.length);
  view.setUint16(6, n * 2);
  const starts = [65, 0x215b, 0xffff],
    ends = [array ? 67 : 66, 0x215b, 0xffff];
  const deltas = [array ? 1 : -64, 2 - 0x215b, 1];
  for (let i = 0; i < n; i++) {
    view.setUint16(14 + i * 2, ends[i]);
    view.setUint16(16 + n * 2 + i * 2, starts[i]);
    view.setInt16(16 + n * 4 + i * 2, deltas[i]);
  }
  if (array) {
    view.setUint16(16 + n * 6, n * 2);
    [1, 0, 2].forEach((v, i) => view.setUint16(16 + n * 8 + i * 2, v));
  }
  return bytes;
}

export function coverageFont(cmap?: Uint8Array, includeFraction = false): Uint8Array {
  const tables = sfntTables(legacyKerningFont('valid'));
  tables.delete('GPOS');
  tables.delete('GSUB');
  tables.delete('kern');
  tables.set(
    'cmap',
    cmap ??
      coverageCmap([
        {
          platform: 3,
          encoding: 10,
          data: coverageFormat12([
            [32, 32, 3],
            [65, 65, 1],
            [86, 86, 2],
            ...(includeFraction ? [[0x215b, 0x215b, 1]] : []),
          ]),
        },
      ]),
  );
  new DataView(tables.get('head')!.buffer).setUint32(8, 0);
  const entries = [...tables].sort(([a], [b]) => a.localeCompare(b));
  const bytes = new Uint8Array(
    12 + entries.length * 16 + entries.reduce((n, [, b]) => n + Math.ceil(b.length / 4) * 4, 0),
  );
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x10000);
  view.setUint16(4, entries.length);
  const power = 2 ** Math.floor(Math.log2(entries.length));
  view.setUint16(6, power * 16);
  view.setUint16(8, Math.log2(power));
  view.setUint16(10, entries.length * 16 - power * 16);
  const sum = (start: number, length: number) => {
    let result = 0;
    for (let at = start; at < start + length; at += 4) result = (result + view.getUint32(at)) >>> 0;
    return result;
  };
  let offset = 12 + entries.length * 16,
    head = 0;
  entries.forEach(([tag, data], i) => {
    const at = 12 + i * 16;
    [...tag].forEach((c, j) => (bytes[at + j] = c.charCodeAt(0)));
    view.setUint32(at + 8, offset);
    view.setUint32(at + 12, data.length);
    bytes.set(data, offset);
    view.setUint32(at + 4, sum(offset, Math.ceil(data.length / 4) * 4));
    if (tag === 'head') head = offset;
    offset += Math.ceil(data.length / 4) * 4;
  });
  view.setUint32(head + 8, (0xb1b0afba - sum(0, bytes.length)) >>> 0);
  return bytes;
}

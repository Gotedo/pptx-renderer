export function emfRecord(type: number, payload = new Uint8Array()): Uint8Array {
  const bytes = new Uint8Array(8 + Math.ceil(payload.length / 4) * 4);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, type, true);
  view.setUint32(4, bytes.length, true);
  bytes.set(payload, 8);
  return bytes;
}
export function intRecord(type: number, ...values: number[]): Uint8Array {
  const payload = new Uint8Array(values.length * 4),
    view = new DataView(payload.buffer);
  values.forEach((v, i) => view.setInt32(i * 4, v, true));
  return emfRecord(type, payload);
}
export function vectorEmf(
  options: {
    align?: number;
    dx?: number[];
    text?: string;
    height?: number;
    family?: string;
    records?: Uint8Array[];
  } = {},
): Uint8Array {
  const header = new Uint8Array(108),
    h = new DataView(header.buffer);
  h.setUint32(0, 1, true);
  h.setUint32(4, 108, true);
  h.setInt32(16, 639, true);
  h.setInt32(20, 479, true);
  h.setInt32(32, 16933, true);
  h.setInt32(36, 12700, true);
  h.setUint32(40, 0x464d4520, true);
  h.setUint32(44, 0x10000, true);
  h.setUint16(56, 5, true);
  [960, 960, 254, 254].forEach((v, i) => h.setInt32(72 + i * 4, v, true));
  const font = new Uint8Array(324),
    f = new DataView(font.buffer);
  f.setUint32(0, 1, true);
  f.setInt32(4, options.height ?? -40, true);
  f.setInt32(20, 400, true);
  [...(options.family ?? 'Metric Test')].forEach((c, i) =>
    f.setUint16(32 + i * 2, c.charCodeAt(0), true),
  );
  const text = options.text ?? 'Hg',
    offDx = 76 + Math.ceil((text.length * 2) / 4) * 4;
  const call = new Uint8Array(offDx - 8 + (options.dx?.length ?? 0) * 4),
    c = new DataView(call.buffer);
  c.setUint32(16, 1, true);
  c.setFloat32(20, 1, true);
  c.setFloat32(24, 1, true);
  c.setInt32(28, 100, true);
  c.setInt32(32, 150, true);
  c.setUint32(36, text.length, true);
  c.setUint32(40, 76, true);
  if (options.dx) c.setUint32(64, offDx, true);
  for (let i = 0; i < text.length; i++) c.setUint16(68 + i * 2, text.charCodeAt(i), true);
  options.dx?.forEach((d, i) => c.setInt32(offDx - 8 + i * 4, d, true));
  const records = [
    header,
    emfRecord(82, font),
    intRecord(37, 1),
    intRecord(22, options.align ?? 0),
    intRecord(27, 20, 30),
    ...(options.records ?? []),
    emfRecord(84, call),
    intRecord(14, 0, 0, 20),
  ];
  const bytes = new Uint8Array(records.reduce((n, r) => n + r.length, 0));
  let at = 0;
  for (const record of records) {
    bytes.set(record, at);
    at += record.length;
  }
  const view = new DataView(bytes.buffer);
  view.setUint32(48, bytes.length, true);
  view.setUint32(52, records.length, true);
  return bytes;
}

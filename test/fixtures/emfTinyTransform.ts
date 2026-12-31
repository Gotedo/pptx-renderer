/** Own EMF+ polyline, with equivalent geometry expressed in different user units.
 * At scale 0.0001 its 800000-unit line is still 80 device pixels long.
 * No presentation, font, music or third-party binary content is embedded here. */
export function tinyTransformEmf(scale = 0.0001, angle = 0, reflect = false): Uint8Array {
  const version = 0xdbc01002;
  const words = (...values: number[]) => {
    const data = new Uint8Array(values.length * 4),
      v = new DataView(data.buffer);
    values.forEach((value, i) => v.setUint32(i * 4, value, true));
    return data;
  };
  const floats = (...values: number[]) => {
    const data = new Uint8Array(values.length * 4),
      v = new DataView(data.buffer);
    values.forEach((value, i) => v.setFloat32(i * 4, value, true));
    return data;
  };
  const join = (...parts: Uint8Array[]) => {
    const data = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) {
      data.set(part, at);
      at += part.length;
    }
    return data;
  };
  const plus = (type: number, flags: number, data = new Uint8Array()) => {
    const record = new Uint8Array(12 + Math.ceil(data.length / 4) * 4),
      v = new DataView(record.buffer);
    v.setUint16(0, type, true);
    v.setUint16(2, flags, true);
    v.setUint32(4, record.length, true);
    v.setUint32(8, data.length, true);
    record.set(data, 12);
    return record;
  };
  const cos = Math.cos(angle),
    sin = Math.sin(angle),
    sx = reflect ? -scale : scale;
  const path = join(
    words(version, 3, 0),
    floats(0, 0, 80 / scale, 20 / scale, 0, 40 / scale),
    new Uint8Array([0, 1, 1, 0]),
  );
  const pen = join(words(version, 0, 0, 0), floats(2 / scale), words(version, 0, 0xff003b49));
  const payload = join(
    new Uint8Array([69, 77, 70, 43]),
    plus(0x4001, 0, words(version, 0, 100, 100)), // Header, pixel-density metadata.
    plus(0x4030, 2, floats(1)), // Page transform: pixel units, unit scale.
    plus(0x402a, 0, floats(sx * cos, sx * sin, -scale * sin, scale * cos, reflect ? 150 : 30, 30)),
    plus(0x4008, 0x200, pen), // Object 0: pen.
    plus(0x4008, 0x301, path), // Object 1: open path.
    plus(0x4015, 1, words(0)), // Draw path 1 with pen 0.
    plus(0x4002, 0),
  );
  const comment = join(words(70, 12 + payload.length, payload.length), payload);
  const eof = words(14, 20, 0, 0, 20);
  const header = new Uint8Array(108),
    v = new DataView(header.buffer);
  v.setUint32(0, 1, true);
  v.setUint32(4, 108, true);
  v.setInt32(16, 199, true);
  v.setInt32(20, 199, true);
  v.setInt32(32, 5080, true);
  v.setInt32(36, 5080, true);
  v.setUint32(40, 0x464d4520, true);
  v.setUint32(44, 0x10000, true);
  v.setUint32(48, header.length + comment.length + eof.length, true);
  v.setUint32(52, 3, true);
  v.setUint16(56, 2, true);
  [1000, 1000, 254, 254].forEach((value, i) => v.setInt32(72 + i * 4, value, true));
  return join(header, comment, eof);
}

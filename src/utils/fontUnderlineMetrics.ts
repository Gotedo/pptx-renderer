export interface FontUnderlineMetrics {
  unitsPerEm: number;
  position: number;
  thickness: number;
}

/** Read original OpenType decoration metrics without changing font or glyph data. */
export function readFontUnderlineMetrics(bytes: Uint8Array): FontUnderlineMetrics | undefined {
  if (bytes.byteLength < 12 || bytes.byteLength > 16 * 1024 * 1024) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint32(0);
  if (version !== 0x00010000 && version !== 0x4f54544f) return;
  const count = view.getUint16(4);
  if (!count || count > 256 || 12 + count * 16 > bytes.byteLength) return;
  let unitsPerEm: number | undefined;
  let position: number | undefined;
  let thickness: number | undefined;
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16;
    const tag = view.getUint32(at);
    const offset = view.getUint32(at + 8);
    const length = view.getUint32(at + 12);
    if (offset > bytes.byteLength || length > bytes.byteLength - offset) return;
    if (tag === 0x68656164) {
      if (unitsPerEm !== undefined || length < 54) return;
      unitsPerEm = view.getUint16(offset + 18);
    } else if (tag === 0x706f7374) {
      if (position !== undefined || length < 32) return;
      position = view.getInt16(offset + 8);
      thickness = view.getInt16(offset + 10);
    }
  }
  if (
    unitsPerEm === undefined ||
    unitsPerEm < 16 ||
    unitsPerEm > 16384 ||
    position === undefined ||
    Math.abs(position) > unitsPerEm * 2 ||
    thickness === undefined ||
    thickness <= 0 ||
    thickness > unitsPerEm
  )
    return;
  return { unitsPerEm, position, thickness };
}

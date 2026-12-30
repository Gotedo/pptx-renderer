/** Own synthetic rectangular glyphs, generated with FontBuilder; no third-party font data. */
const encoded =
  'AAEAAAANAIAAAwBQR1BPU2yRdI8AAAPQAAAAIEdTVUJskXSPAAAD8AAAACBPUy8yRQBESgAAAVgAAABgY21hcABWAN8AAAHEAAAARGdseWb9OavaAAACFAAAAE5oZWFkWbmknAAAANwAAAA2aGhlYQV6AcQAAAEUAAAAJGhtdHgCvABkAAABuAAAAAprZXJu/0j/WQAAAmQAAAAebG9jYQBBADQAAAIIAAAACm1heHAABgAGAAABOAAAACBuYW1l2ASroAAAAoQAAAEdcG9zdAAtADkAAAOkAAAAKgABAAAAAQAAAMQdzV8PPPUAAwPoAAAAAHwlsIAAAAAAfCWwgAAyAAACJgK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAJYADIAMgImAAEAAAAAAAAAAAAAAAAAAAABAAEAAAAEAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwJYAZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAVgMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAACWAAyADIAMgAyAAAAAAACAAAAAwAAABQAAwABAAAAFAAEADAAAAAIAAgAAgAAACAAQQBW//8AAAAgAEEAVv///+P/wP+sAAEAAAAAAAAAAAAAAA0AGgAnACcAAAABADIAAAImArwAAwAAMyERITIB9P4MArwAAAEAMgAAAiYCvAADAAAzIREhMgH0/gwCvAAAAQAyAAACJgK8AAMAADMhESEyAfT+DAK8AAAAAAAAAQAAABoAAQACAAwAAQAAAAEAAv84AAEAAv84AAAAAAAKAH4AAQAAAAAAAQAYAAAAAQAAAAAAAgAHABgAAQAAAAAAAwAWAB8AAQAAAAAABAAYAAAAAQAAAAAABgAWAB8AAwABBAkAAQAwADUAAwABBAkAAgAOAGUAAwABBAkAAwAsAHMAAwABBAkABAAwADUAAwABBAkABgAsAHNSZW5kZXJlciBLZXJuaW5nIEZpeHR1cmVSZWd1bGFyUmVuZGVyZXJLZXJuaW5nRml4dHVyZQBSAGUAbgBkAGUAcgBlAHIAIABLAGUAcgBuAGkAbgBnACAARgBpAHgAdAB1AHIAZQBSAGUAZwB1AGwAYQByAFIAZQBuAGQAZQByAGUAcgBLAGUAcgBuAGkAbgBnAEYAaQB4AHQAdQByAGUAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAEAAAAJAA5AAMAAAABAAAACgAcAB4AAWxhdG4ACAAEAAAAAP//AAAAAAAAAAEAAAAKABwAHgABbGF0bgAIAAQAAAAA//8AAAAAAAA=';
export function sfntTables(bytes: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    tables = new Map<string, Uint8Array>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.slice(at, at + 4));
    const off = v.getUint32(at + 8),
      len = v.getUint32(at + 12);
    tables.set(tag, bytes.slice(off, off + len));
  }
  return tables;
}
export function legacyKerningFont(mode = ''): Uint8Array {
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  const v = new DataView(bytes.buffer);
  const entries = new Map<string, number>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const at = 12 + i * 16;
    entries.set(String.fromCharCode(...bytes.slice(at, at + 4)), at);
  }
  const go = v.getUint32(entries.get('GPOS')! + 8),
    ko = v.getUint32(entries.get('kern')! + 8);
  if (mode === 'valid') {
    v.setUint16(ko + 6, 20);
    v.setUint16(ko + 10, 1);
  }
  if (mode === 'conflicting-pair') v.setInt16(ko + 28, -100);
  if (mode === 'populated') v.setUint16(go + v.getUint16(go + 6), 1);
  if (mode === 'no-kern') bytes[entries.get('kern')!] = 0x78;
  if (mode === 'vertical') v.setUint16(ko + 8, 0);
  if (mode === 'cross-stream') v.setUint16(ko + 8, 5);
  if (mode === 'unsupported') v.setUint16(ko + 8, 0x101);
  if (mode === 'duplicate')
    bytes.set(bytes.slice(entries.get('head')!, entries.get('head')! + 4), entries.get('kern')!);
  return mode === 'truncated' ? bytes.slice(0, bytes.length - 30) : bytes;
}

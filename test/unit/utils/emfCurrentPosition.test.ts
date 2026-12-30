import { describe, expect, it } from 'vitest';
import { normalizePowerPointMacCurrentPosition } from '../../../src/utils/emfNativeText';
import { intRecord, vectorEmf } from '../helpers/vectorEmf';

function records(bytes: Uint8Array, type: number): DataView[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result: DataView[] = [];
  for (let offset = 0; offset + 8 <= bytes.length; ) {
    const size = view.getUint32(offset + 4, true);
    if (view.getUint32(offset, true) === type)
      result.push(new DataView(bytes.buffer, bytes.byteOffset + offset, size));
    offset += size;
  }
  return result;
}

describe('PowerPoint Mac EMF current-position playback', () => {
  it('paints natural advances while retaining the authored Dx buffer for CP updates', () => {
    for (const align of [0, 1]) {
      const source = vectorEmf({ align, dx: [12, 18] });
      const before = records(source, 84)[0];
      const output = normalizePowerPointMacCurrentPosition(source);
      const call = records(output, 84)[0];
      expect(call.getUint32(72, true)).toBe(0);
      const start = before.getUint32(48, true);
      expect(new Uint8Array(call.buffer, call.byteOffset + start, call.byteLength - start)).toEqual(
        new Uint8Array(before.buffer, before.byteOffset + start, before.byteLength - start),
      );
      if (align === 1) expect(records(output, 27).at(-1)!.getInt32(8, true)).toBe(50);
    }
  });
  it.each([false, true])(
    'advances consecutive centered calls only with explicit Dx=%s',
    (explicit) => {
      const call = records(vectorEmf({ dx: explicit ? [12, 18] : undefined }), 84)[0];
      const copy = new Uint8Array(call.buffer, call.byteOffset, call.byteLength).slice();
      const output = normalizePowerPointMacCurrentPosition(
        vectorEmf({ align: 7, dx: [12, 18], records: [copy] }),
      );
      const calls = records(output, 84);
      expect(calls.map((v) => [v.getInt32(36, true), v.getInt32(40, true)])).toEqual([
        [120, 180],
        [explicit ? 150 : 120, 180],
      ]);
    },
  );
  it.each(['pdy', 'invalidDx', 'overflow'] as const)(
    'preserves unresolved %s without partially rewriting a call',
    (kind) => {
      const source = vectorEmf({ align: 1, dx: [12, 18] });
      const call = records(source, 84)[0];
      if (kind === 'pdy') call.setUint32(52, 8192, true);
      if (kind === 'invalidDx') call.setUint32(72, source.length, true);
      if (kind === 'overflow') call.setInt32(36, 2147483647, true);
      expect(normalizePowerPointMacCurrentPosition(source)).toBe(source);
    },
  );
  it.each([0, 2, 6, 8, 24])('adds CP to the authored reference for alignment %s', (align) => {
    const source = vectorEmf({ align: align | 1, dx: [12, 18] });
    const before = source.slice();
    const output = normalizePowerPointMacCurrentPosition(source);
    const call = records(output, 84)[0];
    expect([call.getInt32(36, true), call.getInt32(40, true)]).toEqual([120, 180]);
    expect(records(output, 22).map((v) => v.getUint32(8, true))).toContain(align);
    expect(
      records(output, 27).map((v) => [v.getInt32(8, true), v.getInt32(12, true)]),
    ).toContainEqual([50, 30]);
    expect(source).toEqual(before);
  });
  it('keeps implicit advances stationary and retains the text and clip payload', () => {
    const source = vectorEmf({ align: 1 });
    const before = records(source, 84)[0];
    const output = normalizePowerPointMacCurrentPosition(source);
    const call = records(output, 84)[0];
    expect([call.getInt32(36, true), call.getInt32(40, true)]).toEqual([120, 180]);
    expect(new Uint8Array(call.buffer, call.byteOffset + 44, call.byteLength - 44)).toEqual(
      new Uint8Array(before.buffer, before.byteOffset + 44, before.byteLength - 44),
    );
    expect(records(output, 27)).toHaveLength(2);
    expect(records(output, 27)[1].getInt32(8, true)).toBe(20);
  });
  it.each([
    [intRecord(54, 30, 40), 130, 190],
    [intRecord(6, 0, 0, 100, 100, 2, 30, 40, 50, 60), 150, 210],
    [intRecord(33), 120, 180],
  ])('tracks an explicit current-position operation', (operation, x, y) => {
    const call = records(
      normalizePowerPointMacCurrentPosition(
        vectorEmf({ align: 1, dx: [12, 18], records: [operation] }),
      ),
      84,
    )[0];
    expect([call.getInt32(36, true), call.getInt32(40, true)]).toEqual([x, y]);
  });
  it('restores CP and alignment after SaveDC', () => {
    const output = normalizePowerPointMacCurrentPosition(
      vectorEmf({
        align: 1,
        dx: [12, 18],
        records: [intRecord(33), intRecord(27, 99, 99), intRecord(22, 24), intRecord(34, -1)],
      }),
    );
    const call = records(output, 84)[0];
    expect([call.getInt32(36, true), call.getInt32(40, true)]).toEqual([120, 180]);
  });
  it('preserves NOUPDATECP, malformed records, unresolved operations and rotated fonts', () => {
    const ordinary = vectorEmf();
    expect(normalizePowerPointMacCurrentPosition(ordinary)).toBe(ordinary);
    const malformed = ordinary.slice(0, 110);
    expect(normalizePowerPointMacCurrentPosition(malformed)).toBe(malformed);
    const unsupported = vectorEmf({
      align: 1,
      dx: [12, 18],
      records: [intRecord(41, 1, 2, 3, 0, 0)],
    });
    expect(normalizePowerPointMacCurrentPosition(unsupported)).toBe(unsupported);
    const rotated = vectorEmf({ align: 1, dx: [12, 18] });
    records(rotated, 82)[0].setInt32(20, 900, true);
    expect(normalizePowerPointMacCurrentPosition(rotated)).toBe(rotated);
  });
});

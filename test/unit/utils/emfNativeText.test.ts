import { describe, expect, it } from 'vitest';
import {
  getEmfFrameViewBox,
  readEmfFontRequests,
  normalizeEmfTextPositions,
  normalizeSvgTextCoordinates,
} from '../../../src/utils/emfNativeText';
import { readTrueTypeMetadata } from '../../../src/utils/trueTypeMetadata';
import { metricFont } from '../helpers/metricFont';
import { intRecord, vectorEmf } from '../helpers/vectorEmf';

const face = { family: 'Metric Test', metadata: readTrueTypeMetadata(metricFont({ typo: true }))! };
function findRecords(bytes: Uint8Array, type: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    out: DataView[] = [];
  for (let at = 0; at + 8 <= bytes.length; ) {
    const size = view.getUint32(at + 4, true);
    if (size < 8) break;
    if (view.getUint32(at, true) === type)
      out.push(new DataView(bytes.buffer, bytes.byteOffset + at, size));
    at += size;
  }
  return out;
}
describe('native EMF text placement', () => {
  it('reads bounded font requests without needing the decoder', () => {
    expect(readEmfFontRequests(vectorEmf())).toEqual(['Metric Test']);
  });
  it.each([
    [0, 186],
    [24, 154],
    [8, 146],
  ])('uses font ascent/leading/em for alignment %s', (align, y) => {
    const source = vectorEmf({ align }),
      before = source.slice();
    const output = normalizeEmfTextPositions(source, [face]);
    expect(findRecords(output, 84)[0].getInt32(40, true)).toBe(y);
    expect(findRecords(output, 22).map((v) => v.getUint32(8, true))).toContain(24);
    expect(source).toEqual(before);
  });
  it('preserves current-position updates using the recorded UTF-16 advances', () => {
    const output = normalizeEmfTextPositions(vectorEmf({ align: 1, dx: [12, 18] }), [face]);
    const call = findRecords(output, 84)[0];
    expect([call.getInt32(36, true), call.getInt32(40, true)]).toEqual([20, 66]);
    expect(
      findRecords(output, 27).map((v) => [v.getInt32(8, true), v.getInt32(12, true)]),
    ).toContainEqual([50, 30]);
  });
  it('keeps an unresolved current-position advance or missing font unchanged', () => {
    const source = vectorEmf({ align: 1 });
    expect(normalizeEmfTextPositions(source, [face])).toBe(source);
    const other = vectorEmf({ family: 'Other' });
    expect(normalizeEmfTextPositions(other, [face])).toBe(other);
  });
  it('respects stock-font selection and restores the parent font after SaveDC', () => {
    const stock = vectorEmf({ records: [intRecord(37, 0x80000011)] });
    expect(normalizeEmfTextPositions(stock, [face])).toBe(stock);
    const restored = vectorEmf({
      records: [intRecord(33), intRecord(37, 0x80000011), intRecord(34, -1)],
    });
    expect(findRecords(normalizeEmfTextPositions(restored, [face]), 84)[0].getInt32(40, true)).toBe(
      186,
    );
  });
  it('uses the physical frame rather than the ink rectangle as image viewport', () => {
    const source = vectorEmf();
    expect(getEmfFrameViewBox(source)).toMatchObject({ left: 0, top: 0 });
    expect(getEmfFrameViewBox(source)?.width).toBeCloseTo((16933 * 960) / 25400);
    expect(getEmfFrameViewBox(source)?.height).toBeCloseTo(480);
  });
  it('collapses UTF-16 positioning entries without changing the authored text', () => {
    const node = { tag: 'text', attrs: { x: '10 10 30', y: '20 20 20' }, text: '𝅜X' };
    normalizeSvgTextCoordinates(node);
    expect(node).toMatchObject({ text: '𝅜X', attrs: { x: '10 30', y: '20 20' } });
  });
  it('does not rewrite glyph-level or already codepoint-level coordinate lists', () => {
    const node = { tag: 'text', attrs: { x: '10 30', y: '20' }, text: '𝅜X' };
    normalizeSvgTextCoordinates(node);
    expect(node.attrs).toEqual({ x: '10 30', y: '20' });
  });
});

import { describe, expect, it } from 'vitest';
import { normalizePowerPointMacSvgText } from '../../../src/utils/emfNaturalText';
import { readTrueTypeMetadata } from '../../../src/utils/trueTypeMetadata';
import { metricFont } from '../helpers/metricFont';
import { intRecord, vectorEmf } from '../helpers/vectorEmf';

const faces = [{ family: 'Metric Test', metadata: readTrueTypeMetadata(metricFont())! }];
const tree = (text = 'Hg') => ({
  tag: 'svg',
  attrs: { viewBox: '0 0 640 480' },
  children: [
    {
      tag: 'text',
      text,
      attrs: { x: '100 123', y: '150', 'font-family': 'Metric Test' },
    },
  ],
});
function change(source: Uint8Array, type: number, offset: number, value: number) {
  const result = source.slice(),
    v = new DataView(result.buffer);
  for (let at = 0; at < result.length; at += v.getUint32(at + 4, true))
    if (v.getUint32(at, true) === type) {
      v.setInt32(at + offset, value, true);
      break;
    }
  return result;
}
describe('native Mac EMF natural SVG text', () => {
  it.each([{ fonts: [] }, { fonts: faces }])(
    'keeps authored fraction digits full-size: %j',
    ({ fonts }) => {
      const svg = tree('1⁄16 beat');
      normalizePowerPointMacSvgText(svg, vectorEmf({ text: '1⁄16 beat' }), fonts);
      expect(svg.children[0].attrs).toMatchObject({
        style: "font-feature-settings:'frac' 0,'numr' 0,'dnom' 0",
      });
      expect(svg.children[0].text).toBe('1⁄16 beat');
    },
  );

  it('preserves explicit positions and unrelated paint while suppressing implicit fraction shaping', () => {
    const svg = tree('1⁄32');
    Object.assign(svg.children[0].attrs, { style: 'opacity:.5;fill:red' });
    normalizePowerPointMacSvgText(svg, vectorEmf({ text: '1⁄32', dx: [20, 20, 20, 20] }), faces);
    expect(svg.children[0].attrs.x).toBe('100 123');
    expect(svg.children[0].attrs).toMatchObject({
      style: "opacity:.5;fill:red;font-feature-settings:'frac' 0,'numr' 0,'dnom' 0",
    });
  });

  it.each(['½ ⅛', '1/16', '12 16', '1⁄', '⁄16'])('retains other numeric text: %s', (text) => {
    const svg = tree(text);
    normalizePowerPointMacSvgText(svg, vectorEmf({ text }), []);
    expect(svg.children[0].attrs).not.toHaveProperty('style');
  });

  it('preserves explicit decoder font-feature settings', () => {
    for (const explicit of [
      { style: "font-feature-settings:'liga' 0" },
      { 'font-feature-settings': "'liga' 0" },
    ]) {
      const svg = tree('1⁄16');
      Object.assign(svg.children[0].attrs, explicit);
      const before = structuredClone(svg);
      normalizePowerPointMacSvgText(svg, vectorEmf({ text: '1⁄16' }), []);
      expect(svg).toEqual(before);
    }
  });
  it('uses one origin so the supplied font determines fractional advances and shaping', () => {
    const svg = tree();
    normalizePowerPointMacSvgText(svg, vectorEmf(), faces);
    expect(svg.children[0].attrs.x).toBe('100');
    expect(svg.children[0].attrs.y).toBe('150');
    expect(svg.children[0].text).toBe('Hg');
  });
  it.each([
    [2, 'end'],
    [6, 'middle'],
  ])('retains alignment %i at its authored reference', (align, anchor) => {
    const svg = tree();
    normalizePowerPointMacSvgText(svg, vectorEmf({ align }), faces);
    expect(svg.children[0].attrs).toMatchObject({ x: '100', 'text-anchor': anchor });
  });
  it('projects centered references through decoder scale and a nonzero bounds origin', () => {
    const svg = tree();
    svg.attrs.viewBox = '0 0 320 240';
    const source = change(change(change(vectorEmf({ align: 6 }), 1, 8, 40), 1, 16, 679), 1, 12, 20);
    normalizePowerPointMacSvgText(svg, source, faces);
    expect(svg.children[0].attrs.x).toBe('30');
  });
  it.each([
    ['explicit advances', (s: Uint8Array) => vectorEmf({ dx: [30, 30] })],
    ['implicit current position', (s: Uint8Array) => change(s, 22, 8, 1)],
    ['right-to-left alignment', (s: Uint8Array) => change(s, 22, 8, 256)],
    ['unknown vertical alignment', (s: Uint8Array) => change(s, 22, 8, 16)],
    ['glyph indices', (s: Uint8Array) => change(s, 84, 52, 16)],
    ['vertical advances', (s: Uint8Array) => change(s, 84, 52, 8192)],
    ['rotation', (s: Uint8Array) => change(s, 82, 20, 300)],
    ['orientation', (s: Uint8Array) => change(s, 82, 24, 300)],
    ['authored font width', (s: Uint8Array) => change(s, 82, 16, 20)],
    ['cell-height font', (s: Uint8Array) => change(s, 82, 12, 40)],
    ['symbol charset', (s: Uint8Array) => change(s, 82, 32, 2 << 24)],
    ['missing Unicode text', (s: Uint8Array) => change(s, 84, 48, 0xffffffff)],
  ])('preserves %s', (_label, input) => {
    const svg = tree(),
      before = structuredClone(svg);
    normalizePowerPointMacSvgText(svg, input(vectorEmf()), faces);
    expect(svg).toEqual(before);
  });
  it.each(['A\u0301', 'a\u200db', 'Hg\n'])(
    'preserves unverified cluster/control positioning: %s',
    (text) => {
      const svg = tree(text),
        before = structuredClone(svg);
      normalizePowerPointMacSvgText(svg, vectorEmf({ text }), faces);
      expect(svg).toEqual(before);
    },
  );
  it('does not mutate any text when decoded Unicode records and nodes cannot be associated', () => {
    const svg = tree('other'),
      before = structuredClone(svg);
    normalizePowerPointMacSvgText(svg, vectorEmf(), faces);
    expect(svg).toEqual(before);
  });
  it('retains unprovided and synthesized font faces', () => {
    for (const supplied of [
      [],
      [{ family: 'Metric Test', metadata: { ...faces[0].metadata, italic: true } }],
    ]) {
      const svg = tree(),
        before = structuredClone(svg);
      normalizePowerPointMacSvgText(svg, vectorEmf(), supplied);
      expect(svg).toEqual(before);
    }
  });
  it('preserves varying y positions, text lengths, and rotated SVG transforms', () => {
    for (const attrs of [
      { y: '150 151' },
      { textLength: '60' },
      { transform: 'matrix(0 1 -1 0 0 0)' },
      { x: '100 120 140' },
      { y: undefined },
      { 'text-anchor': 'middle' },
    ]) {
      const svg = tree();
      Object.assign(svg.children[0].attrs, attrs);
      const before = structuredClone(svg);
      normalizePowerPointMacSvgText(svg, vectorEmf(), faces);
      expect(svg).toEqual(before);
    }
  });
  it('preserves mapped centered calls and keeps later restored identity calls eligible', () => {
    const source = vectorEmf({
      align: 6,
      records: [intRecord(33), intRecord(9, 100, 100), intRecord(34, -1)],
    });
    const svg = tree();
    normalizePowerPointMacSvgText(svg, source, faces);
    expect(svg.children[0].attrs).toMatchObject({ x: '100', 'text-anchor': 'middle' });
    const mapped = tree(),
      before = structuredClone(mapped);
    normalizePowerPointMacSvgText(
      mapped,
      vectorEmf({ align: 6, records: [intRecord(9, 100, 100)] }),
      faces,
    );
    expect(mapped).toEqual(before);
  });
});

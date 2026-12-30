import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderVectorEmfSvg } from '../../../src/utils/vectorEmfRenderer';
import { metricFont } from '../helpers/metricFont';
import { vectorEmf } from '../helpers/vectorEmf';

const decoder = vi.hoisted(() => ({ convertMetafileToSvgTree: vi.fn(), svgTreeToString: vi.fn() }));
vi.mock('emf-converter', () => decoder);
beforeEach(() => {
  decoder.convertMetafileToSvgTree.mockReset();
  decoder.svgTreeToString.mockReset();
  decoder.convertMetafileToSvgTree.mockImplementation(async () => ({
    tag: 'svg',
    attrs: { viewBox: '0 0 640 480' },
    children: [
      { tag: 'text', attrs: { x: '10 10', y: '20 20', 'font-family': 'Metric Test' }, text: '𝅜' },
    ],
  }));
  decoder.svgTreeToString.mockImplementation((tree) => JSON.stringify(tree));
});
describe('vector-only EMF SVG rendering', () => {
  it('uses exclusive Mac bounds without moving nonzero frame origins', async () => {
    const source = vectorEmf();
    const view = new DataView(source.buffer);
    view.setInt32(8, 40, true);
    view.setInt32(12, 20, true);
    view.setInt32(16, 679, true);
    view.setInt32(20, 499, true);
    view.setInt32(24, 265, true);
    const mac = JSON.parse((await renderVectorEmfSvg(source, { textMetrics: 'powerpoint-mac' }))!);
    const office = JSON.parse((await renderVectorEmfSvg(source, {}))!);
    const mb = mac.attrs.viewBox.split(' ').map(Number),
      ob = office.attrs.viewBox.split(' ').map(Number);
    expect(mb.slice(0, 2)).toEqual(ob.slice(0, 2));
    expect(mb[2] / ob[2]).toBeCloseTo(640 / 639, 10);
    expect(mb[3] / ob[3]).toBeCloseTo(480 / 479, 10);
  });
  it('loads supplied fonts, uses native placement and keeps the SVG self-contained', async () => {
    const source = vectorEmf(),
      svg = await renderVectorEmfSvg(source, {
        fontFaces: [{ family: 'Metric Test', source: metricFont({ typo: true }) }],
      });
    const tree = JSON.parse(svg!);
    expect(decoder.convertMetafileToSvgTree.mock.calls[0][0]).not.toBe(source);
    expect(decoder.convertMetafileToSvgTree.mock.calls[0][1].fonts).toHaveLength(1);
    expect(tree.attrs.preserveAspectRatio).toBe('none');
    expect(tree.children[0].tag).toBe('style');
    expect(tree.children[0].text).toContain('base64,');
    expect(tree.children[1]).toMatchObject({ text: '𝅜', attrs: { x: '10', y: '20' } });
  });
  it('retains original GDI placement when explicitly selected', async () => {
    const source = vectorEmf();
    await renderVectorEmfSvg(source, {
      textMetrics: 'gdi',
      fontFaces: [{ family: 'Metric Test', source: metricFont() }],
    });
    expect(decoder.convertMetafileToSvgTree.mock.calls[0][0]).toBe(source);
  });
  it('selects Mac current-position playback only when explicitly requested', async () => {
    const source = vectorEmf({ align: 1, dx: [12, 18] });
    await renderVectorEmfSvg(source, {
      textMetrics: 'powerpoint-mac',
      fontFaces: [{ family: 'Metric Test', source: metricFont({ typo: true }) }],
    });
    const bytes = decoder.convertMetafileToSvgTree.mock.calls[0][0] as Uint8Array;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let found = false;
    for (let at = 0; at + 8 <= bytes.length; at += view.getUint32(at + 4, true)) {
      if (view.getUint32(at, true) === 84) {
        expect([view.getInt32(at + 36, true), view.getInt32(at + 40, true)]).toEqual([120, 216]);
        found = true;
      }
    }
    expect(found).toBe(true);
    decoder.convertMetafileToSvgTree.mockClear();
    await renderVectorEmfSvg(source, {
      fontFaces: [{ family: 'Metric Test', source: metricFont({ typo: true }) }],
    });
    const ordinary = decoder.convertMetafileToSvgTree.mock.calls[0][0] as Uint8Array;
    expect(ordinary).not.toEqual(bytes);
  });
  it('keeps frame units consistent when the decoder scales a large drawing', async () => {
    decoder.convertMetafileToSvgTree.mockResolvedValue({
      tag: 'svg',
      attrs: { viewBox: '0 0 320 240' },
      children: [],
    });
    const tree = JSON.parse((await renderVectorEmfSvg(vectorEmf(), {}))!);
    const box = tree.attrs.viewBox.split(' ').map(Number);
    expect(box[2]).toBeCloseTo((16933 * 960) / 25400 / 2);
    expect(box[3]).toBeCloseTo(240);
  });
  it('does not invoke the decoder after disposal or for a non-EMF file', async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await renderVectorEmfSvg(vectorEmf(), { signal: controller.signal })).toBeNull();
    expect(await renderVectorEmfSvg(new Uint8Array(100), {})).toBeNull();
    expect(decoder.convertMetafileToSvgTree).not.toHaveBeenCalled();
  });
  it('does not publish a decoded SVG when disposal occurs while it is pending', async () => {
    const controller = new AbortController();
    decoder.convertMetafileToSvgTree.mockImplementation(async () => {
      controller.abort();
      return { tag: 'svg', attrs: {} };
    });
    expect(await renderVectorEmfSvg(vectorEmf(), { signal: controller.signal })).toBeNull();
  });
  it('returns null for a decoder refusal', async () => {
    decoder.convertMetafileToSvgTree.mockResolvedValue(null);
    expect(await renderVectorEmfSvg(vectorEmf(), {})).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { parseXml } from '../../../src/parser/XmlParser';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { renderShape } from '../../../src/renderer/ShapeRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

function render(stroke: number, width?: string, length?: string, type = 'oval') {
  const end = `<a:headEnd type="${type}" ${width ? `w="${width}"` : ''} ${length ? `len="${length}"` : ''}/>`;
  const xml = `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="marker"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="952500"/><a:ext cx="1905000" cy="0"/></a:xfrm><a:prstGeom prst="line"/><a:ln w="${stroke * 9525}"><a:solidFill><a:srgbClr val="DC1428"/></a:solidFill>${end}</a:ln></p:spPr></p:sp>`;
  return renderShape(parseShapeNode(parseXml(xml)), createMockRenderContext());
}

describe('native oval line endpoints', () => {
  // Native PowerPoint vector export: 0.75/2/6pt lines x all width/length pairs.
  // Filled oval extents are 2/3/5 times max(line width, 2pt), centered on the endpoint.
  for (const stroke of [1, 8 / 3, 8]) {
    for (const [width, w] of [
      ['sm', 2],
      ['med', 3],
      ['lg', 5],
    ] as const) {
      for (const [length, l] of [
        ['sm', 2],
        ['med', 3],
        ['lg', 5],
      ] as const) {
        it(`preserves native filled extents at stroke=${stroke}, w=${width}, len=${length}`, () => {
          const marker = render(stroke, width, length).querySelector('marker')!;
          const unit = Math.max(stroke, 8 / 3);
          expect(Number(marker.getAttribute('markerWidth'))).toBeCloseTo(l * unit);
          expect(Number(marker.getAttribute('markerHeight'))).toBeCloseTo(w * unit);
          expect(marker.getAttribute('preserveAspectRatio')).toBe('none');
          expect(marker.getAttribute('refX')).toBe('5');
          expect(marker.getAttribute('refY')).toBe('5');
          expect(marker.querySelector('circle')?.getAttribute('r')).toBe('5');
        });
      }
    }
  }
  it('defaults omitted dimensions to medium', () => {
    const marker = render(8).querySelector('marker')!;
    expect(Number(marker.getAttribute('markerWidth'))).toBe(24);
    expect(Number(marker.getAttribute('markerHeight'))).toBe(24);
  });
  it('preserves the distinct triangle outline with native filled-marker dimensions', () => {
    const marker = render(8, 'med', 'med', 'triangle').querySelector('marker')!;
    expect(Number(marker.getAttribute('markerWidth'))).toBe(24);
    expect(Number(marker.getAttribute('markerHeight'))).toBe(24);
    expect(marker.querySelector('polygon')?.getAttribute('points')).toBe('0,5 10,0 10,10');
  });
  it('does not create an endpoint for none', () => {
    expect(render(8, 'med', 'med', 'none').querySelector('marker')).toBeNull();
  });
});

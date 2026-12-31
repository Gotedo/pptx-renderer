import { describe, expect, it } from 'vitest';
import { parseXml } from '../../../src/parser/XmlParser';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { renderShape } from '../../../src/renderer/ShapeRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

function line(kind: string, width: string, length: string, points: number) {
  const xml = `<p:cxnSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvCxnSpPr><p:cNvPr id="1" name="Filled marker"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3810000" cy="0"/></a:xfrm><a:prstGeom prst="straightConnector1"/><a:noFill/><a:ln w="${points * 12700}" cap="flat"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:headEnd type="${kind}" w="${width}" len="${length}"/><a:tailEnd type="${kind}" w="${width}" len="${length}"/></a:ln><a:effectLst/></p:spPr></p:cxnSp>`;
  return renderShape(parseShapeNode(parseXml(xml)), createMockRenderContext());
}

const sizes = ['sm', 'med', 'lg'];
const factors = [2, 3, 5];
const cases = ['triangle', 'stealth'].flatMap((kind) =>
  [0.75, 6].flatMap((points) =>
    sizes.flatMap((width, w) => sizes.map((length, l) => ({ kind, points, width, length, w, l }))),
  ),
);

describe('native filled line-end geometry', () => {
  it.each(cases)('retains independent native extents: $kind/$points/$width/$length', (c) => {
    const element = line(c.kind, c.width, c.length, c.points);
    const markers = [...element.querySelectorAll('marker')];
    expect(markers).toHaveLength(2);
    const unit = Math.max((c.points * 4) / 3, 8 / 3);
    if (c.kind === 'stealth') {
      const notchUnits = [1, 2, 3][c.l];
      expect(Number(markers[0].getAttribute('refX'))).toBeCloseTo((10 * notchUnits) / factors[c.l]);
      expect(Number(markers[1].getAttribute('refX'))).toBeCloseTo(
        (10 * (factors[c.l] - notchUnits)) / factors[c.l],
      );
    }
    for (const marker of markers) {
      expect(Number(marker.getAttribute('markerWidth'))).toBeCloseTo(unit * factors[c.l]);
      expect(Number(marker.getAttribute('markerHeight'))).toBeCloseTo(unit * factors[c.w]);
      expect(marker.getAttribute('preserveAspectRatio')).toBe('none');
    }
  });
  it('joins the stealth shaft at the two-thirds notch without changing authored tips', () => {
    const element = line('stealth', 'med', 'med', 6);
    const [head, tail] = [...element.querySelectorAll('marker')];
    expect(Number(head.getAttribute('refX'))).toBeCloseTo(20 / 3);
    expect(Number(tail.getAttribute('refX'))).toBeCloseTo(10 / 3);
    expect(head.querySelector('path')!.getAttribute('d')).toContain(`L${20 / 3},5`);
    expect(tail.querySelector('path')!.getAttribute('d')).toContain(`L${10 / 3},5`);
    expect(element.querySelector('path[marker-start]')!.getAttribute('d')).toBe('M16,0.5 L384,0.5');
  });
  it('preserves no-end markers', () => {
    expect(line('none', 'lg', 'lg', 6).querySelectorAll('marker')).toHaveLength(0);
  });
});

import { describe, expect, it } from 'vitest';
import { parseXml } from '../../../src/parser/XmlParser';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { renderShape } from '../../../src/renderer/ShapeRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

function render(paths: string, fill = '<a:noFill/>') {
  const node = parseShapeNode(
    parseXml(
      `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Custom paint"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:custGeom><a:pathLst>${paths}</a:pathLst></a:custGeom>${fill}<a:ln w="57150"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:sp>`,
    ),
  );
  return [...renderShape(node, createMockRenderContext()).querySelectorAll('svg > path')];
}
const closed =
  '<a:moveTo><a:pt x="100" y="100"/></a:moveTo><a:cubicBezTo><a:pt x="20" y="100"/><a:pt x="50" y="50"/><a:pt x="100" y="0"/></a:cubicBezTo><a:lnTo><a:pt x="100" y="100"/></a:lnTo><a:close/>';
const open =
  '<a:moveTo><a:pt x="100" y="100"/></a:moveTo><a:cubicBezTo><a:pt x="20" y="100"/><a:pt x="50" y="50"/><a:pt x="100" y="0"/></a:cubicBezTo>';
describe('custom geometry path paint', () => {
  it('keeps the sketch brace fill contour out of its open stroke', () => {
    const paths = render(
      `<a:path w="100" h="100" stroke="0">${closed}</a:path><a:path w="100" h="100" fill="none">${open}</a:path>`,
    );
    expect(paths.length).toBe(2);
    expect(paths[0].getAttribute('stroke')).toBe('none');
    expect(paths[0].getAttribute('fill')).toBe('none');
    expect(paths[1].getAttribute('stroke')).toBe('#000000');
    expect(paths[1].getAttribute('fill')).toBe('none');
    expect(paths[1].getAttribute('d')).not.toContain('Z');
  });
  it('preserves a later normal fill when the first path opts out', () => {
    const paths = render(
      `<a:path w="100" h="100" fill="none">${open}</a:path><a:path w="100" h="100" stroke="false">${closed}</a:path>`,
      '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>',
    );
    expect(paths.length).toBe(2);
    expect(paths[0].getAttribute('fill')).toBe('none');
    expect(paths[1].getAttribute('fill')).toBe('#FF0000');
    expect(paths[1].getAttribute('stroke')).toBe('none');
  });
  it('retains the combined default-paint contour for ordinary custom cutouts', () => {
    const paths = render(
      `<a:path w="100" h="100">${closed}</a:path><a:path w="100" h="100">${closed}</a:path>`,
    );
    expect(paths).toHaveLength(1);
    expect(paths[0].getAttribute('d')?.match(/Z/g)).toHaveLength(2);
  });
});

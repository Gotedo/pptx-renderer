import { describe, expect, it } from 'vitest';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { parseXml } from '../../../src/parser/XmlParser';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

describe('bullet line metrics', () => {
  it.each([
    { alignment: 'ctr', hanging: true, vertical: false, isolate: true },
    { alignment: 'r', hanging: true, vertical: false, isolate: true },
    { alignment: 'l', hanging: false, vertical: false, isolate: false },
    { alignment: 'l', hanging: true, vertical: false, isolate: false },
    { alignment: 'ctr', hanging: true, vertical: true, isolate: false },
  ])('$alignment hanging=$hanging vertical=$vertical', (sample) => {
    const shape = parseShapeNode(
      parseXml(
        `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Bullet metrics"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${sample.alignment}"${sample.hanging ? ' marL="171450" indent="-171450"' : ''}><a:buSzPct val="200000"/><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="1000"/><a:t>Instruction text</a:t></a:r></a:p></p:txBody></p:sp>`,
      ),
    );
    const container = document.createElement('div');
    renderTextBody(shape.textBody!, undefined, createMockRenderContext(), container, {
      isVerticalText: sample.vertical,
    });
    const bullet = container.querySelector('span')!;
    expect(bullet.textContent).toBe('• ');
    expect(bullet.style.fontSize).toBe('20pt');
    expect(bullet.style.lineHeight).toBe(sample.isolate ? '0' : '');
    if (sample.isolate) {
      expect(bullet.style.display).toBe('inline-block');
      expect(bullet.style.height).toBe('0px');
      expect(bullet.querySelector('svg')!.getAttribute('height')).toBe('1');
      expect(bullet.querySelector('svg')!.style.position).toBe('absolute');
      expect(bullet.querySelector('text')!.getAttribute('y')).toBe('0');
    } else {
      expect(bullet.querySelector('svg')).toBeNull();
    }
    if (sample.hanging) expect(bullet.style.width).toBe('18px');
  });
});

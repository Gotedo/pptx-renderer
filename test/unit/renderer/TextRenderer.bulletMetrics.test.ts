import { describe, expect, it } from 'vitest';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { parseXml } from '../../../src/parser/XmlParser';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

describe('bullet line metrics', () => {
  it.each([
    { margin: 342900, indent: -914400, left: 0, width: 96 },
    { margin: 0, indent: -914400, left: 0, width: 96 },
    { margin: 342900, indent: -228600, left: 12, width: 24 },
  ])('preserves the complete hanging-number gutter: %j', ({ margin, indent, left, width }) => {
    const shape = parseShapeNode(
      parseXml(
        `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Hanging number"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr marL="${margin}" indent="${indent}"><a:buAutoNum type="arabicParenR"/></a:pPr><a:r><a:rPr sz="2000"/><a:t>Body</a:t></a:r></a:p></p:txBody></p:sp>`,
      ),
    );
    const container = document.createElement('div');
    renderTextBody(shape.textBody!, undefined, createMockRenderContext(), container);
    const paragraph = container.firstElementChild as HTMLElement;
    const marker = paragraph.querySelector('span')!;
    expect(marker.textContent).toBe('1) ');
    expect(marker.style.position).toBe('absolute');
    expect(parseFloat(marker.style.left)).toBe(left);
    expect(parseFloat(marker.style.width)).toBe(width);
    expect(parseFloat(paragraph.style.paddingLeft)).toBe(margin / 9525);
    expect(parseFloat(paragraph.style.textIndent)).toBe(
      Math.max(0, -margin / 9525 - indent / 9525),
    );
    expect(marker.style.textIndent).toBe('0px');
  });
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

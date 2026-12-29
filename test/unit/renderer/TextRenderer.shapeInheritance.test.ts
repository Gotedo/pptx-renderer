import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';

function fixture() {
  const ctx = createMockRenderContext();
  ctx.presentation.defaultTextStyle = xmlNode(
    '<defaultTextStyle><lvl2pPr algn="l"><defRPr sz="1800"/></lvl2pPr></defaultTextStyle>',
  );
  ctx.master.textStyles.otherStyle = xmlNode(
    '<otherStyle><lvl2pPr algn="ctr"><defRPr sz="4200"/></lvl2pPr></otherStyle>',
  );
  ctx.master.textStyles.bodyStyle = xmlNode(
    '<bodyStyle><lvl2pPr algn="ctr"><defRPr sz="3200"/></lvl2pPr></bodyStyle>',
  );
  const body: TextBody = {
    listStyle: xmlNode(
      '<lstStyle><defPPr algn="r"><defRPr sz="9600"/></defPPr><lvl1pPr algn="ctr"><defRPr sz="1200"/></lvl1pPr></lstStyle>',
    ),
    paragraphs: [{ level: 1, runs: [{ text: 'ICONOGRAPHY' }] }],
  };
  return { ctx, body, container: document.createElement('div') };
}

describe('ordinary shape text inheritance (native Biotherm matrix)', () => {
  it('uses presentation defaults when the local level is missing, independent of master otherStyle and local defPPr', () => {
    const { ctx, body, container } = fixture();
    renderTextBody(body, undefined, ctx, container, { isShapeText: true });
    expect((container.firstElementChild as HTMLElement).style.textAlign).toBe('left');
    expect(container.querySelector('span')!.style.fontSize).toBe('18pt');
  });

  it('uses explicit local levels and paragraph overrides above presentation defaults', () => {
    const { ctx, body, container } = fixture();
    body.listStyle = xmlNode(
      '<lstStyle><lvl2pPr algn="r"><defRPr sz="1600"/></lvl2pPr></lstStyle>',
    );
    body.paragraphs.push({
      level: 1,
      properties: xmlNode('<pPr algn="ctr"><defRPr sz="900"/></pPr>'),
      runs: [{ text: 'Override' }],
    });
    renderTextBody(body, undefined, ctx, container, { isShapeText: true });
    const paragraphs = [...container.children] as HTMLElement[];
    expect(paragraphs.map((p) => p.style.textAlign)).toEqual(['right', 'center']);
    expect([...container.querySelectorAll('span')].map((s) => s.style.fontSize)).toEqual([
      '16pt',
      '9pt',
    ]);
  });

  it('retains the master body cascade for placeholders', () => {
    const { ctx, body, container } = fixture();
    body.listStyle = undefined;
    renderTextBody(body, { type: 'body' }, ctx, container, { isShapeText: true });
    expect((container.firstElementChild as HTMLElement).style.textAlign).toBe('center');
    expect(container.querySelector('span')!.style.fontSize).toBe('32pt');
  });

  it('retains master otherStyle for non-shape callers such as table cells', () => {
    const { ctx, body, container } = fixture();
    body.listStyle = undefined;
    renderTextBody(body, undefined, ctx, container);
    expect((container.firstElementChild as HTMLElement).style.textAlign).toBe('center');
    expect(container.querySelector('span')!.style.fontSize).toBe('42pt');
  });
});

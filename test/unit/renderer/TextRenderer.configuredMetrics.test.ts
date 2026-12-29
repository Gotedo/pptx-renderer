import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';

function body(spacing = '<lnSpc><spcPct val="130000"/></lnSpc>', bodyPr?: string): TextBody {
  return {
    bodyProperties: bodyPr ? xmlNode(bodyPr) : undefined,
    listStyle: xmlNode(
      '<lstStyle><lvl1pPr><defRPr sz="1200"><latin typeface="Metric Face"/></defRPr></lvl1pPr></lstStyle>',
    ),
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(`<pPr>${spacing}</pPr>`),
        runs: [{ text: 'Native leading' }],
      },
    ],
  };
}

describe('configured font line metrics', () => {
  it('keeps later plain runs and an explicit bullet font plain after a bold first run', () => {
    const ctx = createMockRenderContext();
    ctx.fontLineHeightUnit = () => 1.2;
    const content = body();
    content.paragraphs[0].properties = xmlNode(
      '<pPr marL="171450" indent="-171450" algn="ctr"><buFont typeface="Arial"/><buChar char="•"/></pPr>',
    );
    content.paragraphs[0].runs = [
      { text: 'Bold italic', properties: xmlNode('<rPr b="1" i="1"/>') },
      { text: 'Plain inherited' },
      { text: 'Plain explicit', properties: xmlNode('<rPr b="0" i="0"/>') },
    ];
    const container = document.createElement('div');
    renderTextBody(content, undefined, ctx, container);
    const spans = [...container.querySelectorAll('span')];
    expect(spans[0].style.fontWeight).toBe('normal');
    expect(spans[0].style.fontStyle).toBe('normal');
    for (const run of spans.slice(2)) {
      expect(run.style.fontWeight).toBe('normal');
      expect(run.style.fontStyle).toBe('normal');
    }
  });

  it.each([
    { spacing: '<lnSpc><spcPct val="130000"/></lnSpc>', expected: '1.56', vertical: false },
    { spacing: '', expected: '1.2', vertical: false },
    { spacing: '<lnSpc><spcPts val="2000"/></lnSpc>', expected: '20pt', vertical: false },
    { spacing: '<lnSpc><spcPct val="130000"/></lnSpc>', expected: '1', vertical: true },
  ])('resolves $spacing with vertical=$vertical', ({ spacing, expected, vertical }) => {
    const ctx = createMockRenderContext();
    ctx.fontLineHeightUnit = (family) => (family === 'Metric Face' ? 1.2 : undefined);
    const container = document.createElement('div');
    renderTextBody(body(spacing), undefined, ctx, container, {
      defaultLineHeight: '1.1',
      isVerticalText: vertical,
    });
    const paragraph = container.firstElementChild as HTMLElement;
    expect(paragraph.style.lineHeight).toBe(expected);
    if (!vertical && !spacing.includes('spcPts'))
      expect(paragraph.style.fontFamily).toContain('Metric Face');
  });

  it('uses native units for autofit reduction and percentage paragraph spacing', () => {
    const ctx = createMockRenderContext();
    ctx.fontLineHeightUnit = () => 1.2;
    const container = document.createElement('div');
    const content = body(
      '<lnSpc><spcPct val="130000"/></lnSpc><spcBef><spcPct val="50000"/></spcBef><spcAft><spcPct val="50000"/></spcAft>',
      '<bodyPr><normAutofit fontScale="50000" lnSpcReduction="20000"/></bodyPr>',
    );
    renderTextBody(content, undefined, ctx, container);
    const paragraph = container.firstElementChild as HTMLElement;
    expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(1.32, 6);
    expect(paragraph.style.fontSize).toBe('6pt');
    expect(paragraph.style.marginTop).toBe('7.2pt');
    expect(paragraph.style.marginBottom).toBe('7.2pt');
  });

  it('trims only the last paragraph half-leading when outer spacing is suppressed', () => {
    const ctx = createMockRenderContext();
    ctx.fontLineHeightUnit = () => 1.2;
    const container = document.createElement('div');
    const content = body();
    content.paragraphs.push({ ...content.paragraphs[0] });
    renderTextBody(content, undefined, ctx, container, { trimOuterParagraphSpacing: true });
    expect((container.children[0] as HTMLElement).style.marginBottom).toBe('');
    expect((container.children[1] as HTMLElement).style.marginBottom).toBe('-2.16pt');
  });

  it('restores the existing cascade after a configured font fails to load', async () => {
    const ctx = createMockRenderContext();
    let unit: number | undefined = 1.2;
    let settled!: () => void;
    ctx.fontLineHeightUnit = () => unit;
    ctx.configuredFontsReady = new Promise<void>((resolve) => {
      settled = resolve;
    });
    ctx.asyncTasks = [];
    const container = document.createElement('div');
    renderTextBody(body(), undefined, ctx, container);
    const paragraph = container.firstElementChild as HTMLElement;
    expect(paragraph.style.lineHeight).toBe('1.56');
    unit = undefined;
    settled();
    await Promise.all(ctx.asyncTasks);
    expect(paragraph.style.lineHeight).toBe('1.547');
    expect(paragraph.style.fontFamily).toBe('');
    expect(paragraph.style.fontWeight).toBe('');
    expect(container.querySelector('span')!.style.fontWeight).toBe('');
    expect(container.querySelector('span')!.style.fontStyle).toBe('');
  });
});

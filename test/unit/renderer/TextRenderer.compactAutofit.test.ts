import { describe, expect, it } from 'vitest';
import { renderTextBody, type RenderTextBodyOptions } from '../../../src/renderer/TextRenderer';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function fixture({ scale = 55000, spacing = 110000, reduction = 20000, size = 28 } = {}): TextBody {
  return {
    bodyProperties: xmlNode(
      `<bodyPr><normAutofit fontScale="${scale}" lnSpcReduction="${reduction}"/></bodyPr>`,
    ),
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          `<pPr><lnSpc><spcPct val="${spacing}"/></lnSpc><buNone/><defRPr sz="${size * 100}" b="1"><latin typeface="Arial"/></defRPr></pPr>`,
        ),
        runs: [{ text: 'AgQp' }, { text: '\n' }, { text: 'AAAA' }],
      },
    ],
  };
}
function render(body = fixture(), options: RenderTextBodyOptions = {}, metricUnit?: number) {
  const container = document.createElement('div');
  const ctx = createMockRenderContext();
  ctx.fontLineHeightUnit = () => metricUnit;
  renderTextBody(body, undefined, ctx, container, options);
  return container.firstElementChild as HTMLElement;
}

describe('uniform compact shrinking-autofit paragraph strut', () => {
  it('matches native 28pt at 55% with a 15pt Arial bold strut in compact spacing', () => {
    const paragraph = render();
    expect(paragraph.style.fontSize).toBe('15pt');
    expect(paragraph.style.fontFamily).toContain('Arial');
    expect(paragraph.style.fontWeight).toBe('bold');
    expect(paragraph.style.lineHeight).toBe('1.071');
    expect(
      [...paragraph.querySelectorAll('span')]
        .filter((e) => e.textContent?.trim())
        .every((e) => e.style.fontSize === '15pt'),
    ).toBe(true);
  });
  it.each([
    { spacing: 150000 },
    { reduction: 0 },
    { spacing: 120000 },
    { spacing: 0 },
    { spacing: 10000 },
    { spacing: 20000 },
    { scale: 100000 },
    { scale: 150000 },
    { scale: 0 },
    { size: 1, scale: 20000 },
  ])('keeps the fractional strut outside compact shrinking: %j', (settings) => {
    const size = settings.size ?? 28,
      scale = settings.scale ?? 55000;
    expect(parseFloat(render(fixture(settings)).style.fontSize)).toBeCloseTo(
      (size * scale) / 100000,
    );
  });
  it.each(['size', 'family', 'weight', 'italic', 'baseline', 'symbol', 'break', 'space'])(
    'keeps mixed %s metrics on the existing cascade',
    (difference) => {
      const body = fixture();
      const props = {
        size: '<rPr sz="3000"/>',
        family: '<rPr><latin typeface="Calibri"/></rPr>',
        weight: '<rPr b="0"/>',
        italic: '<rPr i="1"/>',
        baseline: '<rPr baseline="10000"/>',
        symbol: '<rPr><sym typeface="Wingdings"/></rPr>',
        break: '<rPr sz="3000"/>',
        space: '<rPr sz="3000"/>',
      }[difference]!;
      const run = body.paragraphs[0].runs[difference === 'break' ? 1 : 2];
      if (difference === 'space') run.text = ' ';
      run.properties = xmlNode(props);
      expect(parseFloat(render(body).style.fontSize)).toBeCloseTo(15.4);
    },
  );
  it.each(['', '   '])('preserves invisible paragraphs: %j', (text) => {
    const body = fixture();
    body.paragraphs[0].runs = [{ text }];
    expect(parseFloat(render(body).style.fontSize)).toBeCloseTo(15.4);
  });
  it('preserves inherited noAutofit resets', () => {
    const body = fixture();
    body.layoutBodyProperties = body.bodyProperties;
    body.bodyProperties = xmlNode('<bodyPr><noAutofit/></bodyPr>');
    expect(render(body).style.fontSize).toBe('28pt');
  });
  it.each([{ isVerticalText: true }, { isTableText: true }])(
    'preserves the calibrated container lane: %j',
    (options) => {
      expect(parseFloat(render(fixture(), options).style.fontSize)).toBeCloseTo(15.4);
    },
  );
  it('preserves explicit host metric overrides', () => {
    expect(parseFloat(render(fixture(), {}, 1.2).style.fontSize)).toBeCloseTo(15.4);
  });
});

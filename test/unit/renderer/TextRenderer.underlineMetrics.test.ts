import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function render(kind = 'authored', vertical = false) {
  const ctx = createMockRenderContext();
  ctx.slide.rels.set('web', {
    type: 'hyperlink',
    target: 'https://example.com/',
    targetMode: 'External',
  });
  const link = kind === 'link' ? '<hlinkClick r:id="web"/>' : '';
  const underline = kind === 'plain' || kind === 'strike' ? 'none' : 'sng';
  const body = {
    paragraphs: [
      {
        level: 0,
        properties: kind === 'inherited' ? xmlNode('<pPr><defRPr u="sng"/></pPr>') : undefined,
        runs: [
          {
            text: 'AgQp gap',
            properties: xmlNode(
              `<rPr xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ${kind === 'inherited' ? '' : `u="${underline}"`} ${kind === 'strike' ? 'strike="sngStrike"' : ''}><solidFill><srgbClr val="112233"/></solidFill><uFill><solidFill><srgbClr val="33AA55"/></solidFill></uFill>${link}</rPr>`,
            ),
          },
        ],
      },
    ],
  };
  const container = document.createElement('div');
  renderTextBody(body, undefined, ctx, container, { isVerticalText: vertical });
  return container.querySelector<HTMLElement>('span,a')!;
}

describe('font-metric authored underline paint', () => {
  it.each(['authored', 'inherited'])('uses continuous font metrics for %s underline', (kind) => {
    const e = render(kind);
    expect(e.style.textDecoration).toContain('underline');
    expect(e.style.textUnderlinePosition).toBe('from-font');
    expect(e.style.textDecorationThickness).toBe('from-font');
    expect(e.style.textDecorationSkipInk).toBe('none');
    expect(e.style.textUnderlineOffset).toBe('auto');
    expect(e.style.color).toBe('rgb(17, 34, 51)');
    const color = document.createElement('span');
    color.style.color = e.style.textDecorationColor;
    expect(color.style.color).toBe('rgb(51, 170, 85)');
  });
  it.each(['link', 'plain', 'strike'])('preserves the separate %s decoration contract', (kind) => {
    const e = render(kind);
    expect(e.style.textUnderlinePosition || '').toBe('');
    expect(e.style.textDecorationThickness || '').toBe('');
    expect(e.style.textDecorationSkipInk || '').toBe('');
    if (kind === 'link') expect(e.style.textDecoration).toContain('underline');
    if (kind === 'strike') expect(e.style.textDecoration).toBe('line-through');
  });
  it('retains vertical underline placement', () => {
    const e = render('authored', true);
    expect(e.style.textDecoration).toContain('underline');
    expect(e.style.textUnderlinePosition || '').toBe('');
  });
});

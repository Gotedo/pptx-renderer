import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function render(
  kind: 'number' | 'character',
  font: string | undefined,
  bold: boolean,
  fit = 'noAutofit',
) {
  const container = document.createElement('div');
  renderTextBody(
    {
      bodyProperties: xmlNode(`<bodyPr wrap="square"><${fit}/></bodyPr>`),
      paragraphs: [
        {
          properties: xmlNode(
            `<pPr marL="914400" indent="-914400">${font ? `<buFont typeface="${font}"/>` : ''}${kind === 'number' ? '<buAutoNum type="arabicParenR"/>' : '<buChar char="o"/>'}<defRPr b="0"><latin typeface="Arial"/></defRPr></pPr>`,
          ),
          runs: [
            {
              text: 'Example',
              properties: xmlNode(
                `<rPr sz="2400" b="${bold ? 1 : 0}" i="1"><latin typeface="Courier New"/></rPr>`,
              ),
            },
          ],
          level: 0,
        },
      ],
    },
    undefined,
    createMockRenderContext(),
    container,
  );
  return container.firstElementChild!.firstElementChild as HTMLElement;
}

describe('automatic-number marker fonts', () => {
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    for (const font of [undefined, '+mj-lt', 'Times New Roman'])
      for (const bold of [false, true]) {
        it(`follows the first visible text instead of buFont=${font}, fit=${fit}, bold=${bold}`, () => {
          const marker = render('number', font, bold, fit);
          expect(marker.textContent).toBe('1) ');
          expect(marker.style.fontFamily).toContain('Courier New');
          expect(marker.style.fontWeight).toBe(bold ? 'bold' : 'normal');
          expect(marker.style.fontStyle).toBe('italic');
        });
      }
  it('retains literal and theme bullet fonts for character bullets', () => {
    expect(render('character', 'Times New Roman', true).style.fontFamily).toContain(
      'Times New Roman',
    );
    expect(render('character', '+mj-lt', true).style.fontFamily).not.toContain('Courier New');
  });
  it('follows the text family without inheriting bold/italic for an unspecified character font', () => {
    const marker = render('character', undefined, true);
    expect(marker.style.fontFamily).toContain('Courier New');
    expect(marker.style.fontWeight).toBe('normal');
    expect(marker.style.fontStyle).toBe('normal');
  });
});

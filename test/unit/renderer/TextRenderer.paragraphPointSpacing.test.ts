import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function render(value: number, kind = 'spcPts', inherited = false, trim = false) {
  const spacing = `<spcBef><${kind} val="${value}"/></spcBef><spcAft><${kind} val="${value}"/></spcAft>`;
  const body: TextBody = {
    bodyProperties: xmlNode('<bodyPr><noAutofit/></bodyPr>'),
    listStyle: inherited
      ? xmlNode(`<lstStyle><lvl1pPr>${spacing}</lvl1pPr></lstStyle>`)
      : undefined,
    paragraphs: [0, 1, 2].map(() => ({
      level: 0,
      properties: xmlNode(`<pPr>${inherited ? '' : spacing}<buNone/></pPr>`),
      runs: [
        { text: 'AgQp', properties: xmlNode('<rPr sz="2000"><latin typeface="Arial"/></rPr>') },
      ],
    })),
  };
  const container = document.createElement('div');
  renderTextBody(body, undefined, createMockRenderContext(), container, {
    trimOuterParagraphSpacing: trim,
  });
  return [...container.children] as HTMLElement[];
}

describe('native whole-point paragraph spacing', () => {
  it.each([false, true])(
    'rounds authored point spacing, including half-up ties (inherited=%s)',
    (inherited) => {
      for (const [source, points] of [
        [0, 0],
        [625, 6],
        [650, 7],
        [675, 7],
        [725, 7],
        [750, 8],
        [775, 8],
        [1200, 12],
      ]) {
        const paragraph = render(source, 'spcPts', inherited)[1];
        expect(parseFloat(paragraph.style.marginTop)).toBe(points);
        expect(parseFloat(paragraph.style.marginBottom)).toBe(points);
      }
    },
  );
  it('trims only outer edges while retaining rounded internal margins', () => {
    const [first, middle, last] = render(750, 'spcPts', false, true);
    expect(first.style.marginTop).toBe('0px');
    expect(first.style.marginBottom).toBe('8pt');
    expect(middle.style.marginTop).toBe('8pt');
    expect(middle.style.marginBottom).toBe('8pt');
    expect(last.style.marginTop).toBe('8pt');
    expect(last.style.marginBottom).toBe('0px');
  });
  it.each([false, true])('keeps fractional percentage spacing (inherited=%s)', (inherited) => {
    const paragraph = render(25000, 'spcPct', inherited)[1];
    expect(paragraph.style.marginTop).toBe('5.95pt');
    expect(paragraph.style.marginBottom).toBe('5.95pt');
  });
});

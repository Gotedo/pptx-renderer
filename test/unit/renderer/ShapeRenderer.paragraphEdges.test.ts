import { describe, expect, it } from 'vitest';
import { parseXml } from '../../../src/parser/XmlParser';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { renderShape } from '../../../src/renderer/ShapeRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

describe('shape first/last paragraph spacing', () => {
  it.each([
    { own: '1', fallback: undefined, preserve: true },
    { own: 'true', fallback: undefined, preserve: true },
    { own: '0', fallback: '1', preserve: false },
    { own: 'false', fallback: '1', preserve: false },
    { own: undefined, fallback: '1', preserve: true },
    { own: undefined, fallback: undefined, preserve: false },
  ])('resolves own=$own and fallback=$fallback', ({ own, fallback, preserve }) => {
    const node = parseShapeNode(
      parseXml(
        `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Paragraph edges"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="2743200"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr${own === undefined ? '' : ` spcFirstLastPara="${own}"`} anchor="t" wrap="square"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:spcBef><a:spcPts val="1200"/></a:spcBef><a:spcAft><a:spcPts val="1400"/></a:spcAft></a:pPr><a:r><a:rPr sz="1200"/><a:t>Edge spacing</a:t></a:r></a:p></p:txBody></p:sp>`,
      ),
    );
    if (fallback)
      node.textBody!.layoutBodyProperties = parseXml(
        `<a:bodyPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" spcFirstLastPara="${fallback}"/>`,
      );
    const result = renderShape(node, createMockRenderContext());
    const paragraph = result.querySelector('span')!.parentElement!;
    expect(paragraph.style.marginTop).toBe(preserve ? '12pt' : '0px');
    expect(paragraph.style.marginBottom).toBe(preserve ? '14pt' : '0px');
  });
});

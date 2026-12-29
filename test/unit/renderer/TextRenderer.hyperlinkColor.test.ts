import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { parseXml } from '../../../src/parser/XmlParser';
import { createMockRenderContext } from '../helpers/mockContext';

const hyperlinkColorUri = '{A12FA001-AC4F-418D-AE19-62706E023703}';
function extension(value: string, uri = hyperlinkColorUri) {
  return `<a:extLst><a:ext uri="${uri}"><hc:hlinkClr
    xmlns:hc="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor"
    val="${value}"/></a:ext></a:extLst>`;
}

function render(
  options: {
    value?: string;
    uri?: string;
    color?: string;
    neighborColor?: string;
    inherited?: boolean;
    paragraphColor?: boolean;
    runOverride?: boolean;
  } = {},
) {
  const fill = `<a:solidFill><a:srgbClr val="${options.color ?? 'FF0000'}"/></a:solidFill>`;
  const neighborFill = `<a:solidFill><a:srgbClr val="${options.neighborColor ?? options.color ?? 'FF0000'}"/></a:solidFill>`;
  const hyperlink = `<a:hlinkClick r:id="rId1">${options.value ? extension(options.value, options.uri) : ''}</a:hlinkClick>`;
  const node = parseShapeNode(
    parseXml(`<p:sp
    xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
    xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
    xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <p:nvSpPr><p:cNvPr id="1" name="Hyperlink color"/></p:nvSpPr>
    <p:spPr><a:prstGeom prst="rect"/></p:spPr>
    <p:txBody><a:bodyPr/><a:lstStyle/>
      <a:p><a:pPr><a:defRPr>${options.paragraphColor ? fill : ''}${options.inherited ? hyperlink : ''}</a:defRPr></a:pPr>
        <a:r><a:rPr>${neighborFill}</a:rPr><a:t>PLEASE FIND A </a:t></a:r>
        <a:r><a:rPr>${options.paragraphColor ? '' : fill}${options.inherited ? (options.runOverride ? '<a:hlinkClick r:id="rId1"/>' : '') : hyperlink}</a:rPr><a:t>LINK</a:t></a:r>
      </a:p>
    </p:txBody></p:sp>`),
  );
  const ctx = createMockRenderContext();
  ctx.slide.rels.set('rId1', {
    type: 'hyperlink',
    target: 'https://example.com/',
    targetMode: 'External',
  });
  const target = document.createElement('div');
  renderTextBody(node.textBody!, undefined, ctx, target);
  return [...target.querySelectorAll('a')].find((a) => a.textContent === 'LINK')!;
}

describe('Office hyperlink-color extension', () => {
  it('preserves explicit red matching neighboring text when hlinkClr is tx (Biotherm slide 23)', () => {
    const link = render({ value: 'tx' });
    expect(link.style.color).toBe('rgb(255, 0, 0)');
    expect(link.href).toBe('https://example.com/');
    expect(link.style.textDecoration).toContain('underline');
  });

  it('uses inherited paragraph text color when tx has no local run fill', () => {
    expect(render({ value: 'tx', paragraphColor: true }).style.color).toBe('rgb(255, 0, 0)');
  });

  it('inherits the hyperlink color choice with default run properties', () => {
    expect(render({ value: 'tx', inherited: true }).style.color).toBe('rgb(255, 0, 0)');
  });

  it('resets the inherited choice when the run authors a new ordinary hyperlink', () => {
    expect(render({ value: 'tx', inherited: true, runOverride: true }).style.color).toBe(
      'rgb(5, 99, 193)',
    );
  });

  it('honors explicit hlink even for a custom RGB text fill', () => {
    expect(render({ value: 'hlink', color: 'E1251B', neighborColor: '212121' }).style.color).toBe(
      'rgb(5, 99, 193)',
    );
  });

  it.each([{}, { value: 'unrecognized' }, { value: 'tx', uri: '{OTHER-EXTENSION}' }])(
    'retains theme hyperlink handling when no recognized choice exists: %j',
    (options) => {
      expect(render(options).style.color).toBe('rgb(5, 99, 193)');
    },
  );
});

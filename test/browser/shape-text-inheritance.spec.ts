import { expect, test } from '@playwright/test';

test('ordinary and grouped shapes use presentation list defaults while placeholders keep master styles', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const { createMockRenderContext } = await import('/test/unit/helpers/mockContext.ts');
    const rows = [];
    for (const grouped of [false, true])
      for (const mode of ['ordinary', 'autoshape', 'local-level', 'paragraph', 'placeholder'])
        for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit']) {
          const p = presentation();
          const ctx = createMockRenderContext();
          p.width = 600;
          p.height = 400;
          p.defaultTextStyle = parseXml(
            '<defaultTextStyle><lvl2pPr algn="l"><defRPr sz="1800"><latin typeface="Arial"/></defRPr></lvl2pPr></defaultTextStyle>',
          );
          ctx.master.textStyles.otherStyle = parseXml(
            '<otherStyle><lvl2pPr algn="ctr"><defRPr sz="4200"/></lvl2pPr></otherStyle>',
          );
          ctx.master.textStyles.bodyStyle = parseXml(
            '<bodyStyle><lvl2pPr algn="ctr"><defRPr sz="3200"/></lvl2pPr></bodyStyle>',
          );
          p.layouts.set('layout', ctx.layout);
          p.masters.set('master', ctx.master);
          p.themes.set('theme', ctx.theme);
          p.slideToLayout.set(0, 'layout');
          p.layoutToMaster.set('layout', 'master');
          p.masterToTheme.set('master', 'theme');
          const local =
            mode === 'local-level' ? '<a:lvl2pPr algn="r"><a:defRPr sz="1600"/></a:lvl2pPr>' : '';
          const paragraph = mode === 'paragraph' ? 'algn="r"' : '';
          const ph = mode === 'placeholder' ? '<p:ph type="body"/>' : '';
          const defaultStyle =
            mode === 'placeholder' ? '' : '<a:defPPr algn="r"><a:defRPr sz="9600"/></a:defPPr>';
          const shape = `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Inheritance"/><p:cNvSpPr${mode === 'autoshape' ? '' : ' txBox="1"'}/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle>${defaultStyle}${local}</a:lstStyle><a:p><a:pPr lvl="1" ${paragraph}/><a:r><a:t>ICONOGRAPHY</a:t></a:r></a:p></p:txBody></p:sp>`;
          p.slides[0].nodes = [
            grouped
              ? parseGroupNode(
                  parseXml(
                    `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="2286000"/><a:chOff x="0" y="0"/><a:chExt cx="4572000" cy="2286000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                  ),
                )
              : parseShapeNode(parseXml(shape)),
          ];
          const h = renderSlide(p, p.slides[0], { pdfjs: false });
          document.body.appendChild(h.element);
          await h.ready;
          const span = [...h.element.querySelectorAll('span')].find(
            (s) => s.textContent === 'ICONOGRAPHY',
          )!;
          rows.push({
            grouped,
            mode,
            fit,
            align: getComputedStyle(span.parentElement!).textAlign,
            fontSize: getComputedStyle(span).fontSize,
            visible: span.getBoundingClientRect().width > 0,
          });
          h.dispose();
          h.element.remove();
        }
    return rows;
  });
  for (const row of rows) {
    expect(row.align, JSON.stringify(row)).toBe(
      row.mode === 'placeholder'
        ? 'center'
        : ['local-level', 'paragraph'].includes(row.mode)
          ? 'right'
          : 'left',
    );
    const points = row.mode === 'placeholder' ? 32 : row.mode === 'local-level' ? 16 : 18;
    expect(parseFloat(row.fontSize), JSON.stringify(row)).toBeCloseTo((points * 4) / 3, 2);
    expect(row.visible, JSON.stringify(row)).toBe(true);
  }
});

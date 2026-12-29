import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

test('Office text-colored links keep their authored fill inside shapes and groups', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
    const { renderShape } = await import('/src/renderer/ShapeRenderer.ts');
    const { renderGroup } = await import('/src/renderer/GroupRenderer.ts');
    const { createMockRenderContext } = await import('/test/unit/helpers/mockContext.ts');
    document.body.style.cssText = 'margin:0;color:magenta;background:white';
    const rows = [];
    for (const grouped of [false, true])
      for (const mode of ['tx', 'hlink', 'absent']) {
        const ext =
          mode === 'absent'
            ? ''
            : `<a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}"><hc:hlinkClr xmlns:hc="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="${mode}"/></a:ext></a:extLst>`;
        const xml = `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:nvSpPr><p:cNvPr id="1" name="LINK"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2857500" cy="571500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="2400"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr><a:t>A </a:t></a:r><a:r><a:rPr sz="2400"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:hlinkClick r:id="rId1">${ext}</a:hlinkClick></a:rPr><a:t>LINK</a:t></a:r></a:p></p:txBody></p:sp>`;
        const ctx = createMockRenderContext();
        ctx.slide.rels.set('rId1', {
          type: 'hyperlink',
          target: 'https://example.com/',
          targetMode: 'External',
        });
        const element = grouped
          ? renderGroup(
              parseGroupNode(
                parseXml(
                  `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2857500" cy="571500"/><a:chOff x="0" y="0"/><a:chExt cx="2857500" cy="571500"/></a:xfrm></p:grpSpPr>${xml}</p:grpSp>`,
                ),
              ),
              ctx,
              (child, childCtx) =>
                renderShape(child as Parameters<typeof renderShape>[0], childCtx),
            )
          : renderShape(parseShapeNode(parseXml(xml)), ctx);
        const block = document.createElement('div');
        block.style.cssText = 'position:relative;width:300px;height:70px';
        block.append(element);
        document.body.append(block);
        const link = element.querySelector('a')!;
        link.dataset.case = `${mode}-${grouped}`;
        rows.push({ mode, grouped, color: getComputedStyle(link).color, href: link.href });
      }
    await document.fonts.ready;
    return rows;
  });
  for (const row of rows) {
    expect(row.color).toBe(row.mode === 'tx' ? 'rgb(255, 0, 0)' : 'rgb(5, 99, 193)');
    expect(row.href).toBe('https://example.com/');
    const png = PNG.sync.read(
      await page.locator(`[data-case="${row.mode}-${row.grouped}"]`).screenshot(),
    );
    let red = 0,
      blue = 0;
    for (let i = 0; i < png.data.length; i += 4) {
      const [r, g, b] = png.data.subarray(i, i + 3);
      if (r > 200 && g < 80 && b < 80) red++;
      if (b > 140 && r < 80) blue++;
    }
    expect(row.mode === 'tx' ? red : blue).toBeGreaterThan(20);
    expect(row.mode === 'tx' ? blue : red).toBe(0);
  }
});

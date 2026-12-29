import { expect, test } from '@playwright/test';

test('Futura vendor families survive a serif host and retain explicit serif text', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const results = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    document.body.style.fontFamily = 'serif';
    const results = [];
    for (const family of [
      'Futura LT Pro Book',
      'Futura LT Pro Medium',
      'Futura Std Book',
      'Futura Std Medium',
      'Times New Roman',
    ]) {
      const p = presentation();
      p.slides[0].nodes = [
        parseShapeNode(
          parseXml(
            `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="brand text"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr sz="1800"><a:latin typeface="${family}"/></a:rPr><a:t>2021 BRAND LOGO UPDATE</a:t></a:r></a:p></p:txBody></p:sp>`,
          ),
        ),
      ];
      const h = renderSlide(p, p.slides[0], { pdfjs: false });
      document.body.appendChild(h.element);
      await h.ready;
      const text = h.element.querySelector('span')!;
      const paragraph = text.parentElement!;
      results.push({
        family,
        cssFamily: getComputedStyle(text).fontFamily,
        visible: text.getBoundingClientRect().width > 0,
        overflows: paragraph.scrollWidth > paragraph.clientWidth,
      });
      h.dispose();
    }
    return results;
  });
  for (const row of results) {
    const expected =
      row.family === 'Times New Roman'
        ? '"Times New Roman"'
        : `"${row.family}", Futura, sans-serif`;
    expect(row.cssFamily, row.family).toBe(expected);
    expect(row.visible, row.family).toBe(true);
    expect(row.overflows, row.family).toBe(false);
  }
});

import { expect, test } from '@playwright/test';

for (const grouped of [false, true]) {
  test(`symbol font keeps Latin text and hyperlink in a shape, grouped=${grouped}`, async ({
    page,
  }) => {
    await page.goto('/test/browser/blank.html');
    const result = await page.evaluate(async (grouped) => {
      const { parseXml } = await import('/src/parser/XmlParser.ts');
      const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
      const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
      const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
      const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
      const p = presentation();
      p.slides[0].rels.set('link', {
        type: 'hyperlink',
        target: 'https://example.com/',
        targetMode: 'External',
      });
      const namespaces =
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
      const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="symbol link"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2857500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="none"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr sz="2000"><a:latin typeface="Arial"/><a:sym typeface="Wingdings"/><a:hlinkClick r:id="link"/></a:rPr><a:t>Go \uf0e8 now</a:t></a:r></a:p></p:txBody></p:sp>`;
      p.slides[0].nodes = grouped
        ? [
            parseGroupNode(
              parseXml(
                `<p:grpSp ${namespaces}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3810000" cy="1905000"/><a:chOff x="0" y="0"/><a:chExt cx="2857500" cy="1428750"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
              ),
            ),
          ]
        : [parseShapeNode(parseXml(`<p:spTree ${namespaces}>${shape}</p:spTree>`).child('sp'))];
      document.body.style.fontFamily = 'serif';
      const handle = renderSlide(p, p.slides[0], { pdfjs: false });
      document.body.appendChild(handle.element);
      await handle.ready;
      const link = handle.element.querySelector('a')!;
      const symbol = link.querySelector('span')!;
      const result = {
        text: link.textContent,
        href: link.href,
        target: link.target,
        rel: link.rel,
        family: getComputedStyle(link).fontFamily,
        symbolFamily: symbol ? getComputedStyle(symbol).fontFamily : null,
        symbol: symbol?.textContent,
        width: link.getBoundingClientRect().width,
        paragraphHeight: link.parentElement!.getBoundingClientRect().height,
      };
      handle.dispose();
      return result;
    }, grouped);
    expect(result.text).toBe('Go \uf0e8 now');
    expect(result.symbol).toBe('\uf0e8');
    expect(result.family).toBe('Arial');
    expect(result.symbolFamily).toBe('Wingdings');
    expect(result.href).toBe('https://example.com/');
    expect(result.target).toBe('_blank');
    expect(result.rel).toBe('noopener noreferrer');
    expect(result.width).toBeGreaterThan(30);
    expect(result.paragraphHeight).toBeLessThan(65);
  });
}

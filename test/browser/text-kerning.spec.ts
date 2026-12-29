import { expect, test } from '@playwright/test';

test('PowerPoint zero kerning disables pairs through shape, group and autofit layout', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const rows = [];
    for (const grouped of [false, true])
      for (const wrap of ['none', 'square'])
        for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
          for (const size of [10, 12, 24])
            for (const kern of [0, 1200]) {
              const p = presentation();
              const shape = `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Kerning"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1524000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle><a:lvl1pPr><a:defRPr sz="${size * 100}" kern="1200"><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></a:lstStyle><a:p><a:r><a:rPr kern="${kern}"/><a:t>AV</a:t></a:r></a:p><a:p><a:r><a:rPr kern="${kern}"/><a:t>AVATAR To WA AVATAR To WA</a:t></a:r></a:p></p:txBody></p:sp>`;
              p.slides[0].nodes = [
                grouped
                  ? parseGroupNode(
                      parseXml(
                        `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1524000" cy="2286000"/><a:chOff x="0" y="0"/><a:chExt cx="1524000" cy="2286000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                      ),
                    )
                  : parseShapeNode(parseXml(shape)),
              ];
              const h = renderSlide(p, p.slides[0], { pdfjs: false });
              document.body.appendChild(h.element);
              await h.ready;
              const span = [...h.element.querySelectorAll('span')].find(
                (s) => s.textContent === 'AV',
              )!;
              const computed = getComputedStyle(span);
              const expected = kern === 0 || size < 12 ? 'none' : 'normal';
              const canvas = document.createElement('canvas').getContext('2d')!;
              canvas.font = `${computed.fontSize} ${computed.fontFamily}`;
              canvas.fontKerning = expected;
              const paragraph = span.parentElement!;
              const layoutScale =
                paragraph.getBoundingClientRect().width /
                parseFloat(getComputedStyle(paragraph).width);
              const text = h.element.querySelectorAll('span')[1];
              const originalHeight = text.parentElement!.getBoundingClientRect().height;
              text.style.fontKerning = expected;
              const referenceHeight = text.parentElement!.getBoundingClientRect().height;
              rows.push({
                grouped,
                wrap,
                fit,
                size,
                kern,
                expected,
                actual: computed.fontKerning,
                width: span.getBoundingClientRect().width,
                referenceWidth: canvas.measureText('AV').width * layoutScale,
                originalHeight,
                referenceHeight,
              });
              h.dispose();
              h.element.remove();
            }
    return rows;
  });
  for (const row of rows) {
    expect(row.actual, JSON.stringify(row)).toBe(row.expected);
    expect(row.width, JSON.stringify(row)).toBeCloseTo(row.referenceWidth, 1);
    expect(row.originalHeight, JSON.stringify(row)).toBe(row.referenceHeight);
  }
});

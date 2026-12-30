import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const kern of [0, 1200])
    test(`byte fonts preserve native legacy pairs: grouped=${grouped}, kern=${kern}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      const width = await page.evaluate(
        async ({ grouped, kern }) => {
          const { legacyKerningFont } = await import('/test/fixtures/legacyKerningFont.ts');
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
          const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Native pairs"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3810000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr sz="2400" kern="${kern}"><a:latin typeface="Own fixture"/></a:rPr><a:t>AV</a:t></a:r></a:p></p:txBody></p:sp>`;
          const p = presentation();
          p.slides[0].nodes = grouped
            ? [
                parseGroupNode(
                  parseXml(
                    `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3810000" cy="1905000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="1905000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                  ),
                ),
              ]
            : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
          const h = renderSlide(p, p.slides[0], {
            fontFaces: [{ family: 'Own fixture', source: legacyKerningFont() }],
          });
          document.body.append(h.element);
          await h.ready;
          const span = [...h.element.querySelectorAll('span')].find((e) => e.textContent === 'AV')!;
          const width = span.getBoundingClientRect().width;
          h.dispose();
          h.element.remove();
          return width;
        },
        { grouped, kern },
      );
      expect(width).toBeCloseTo(32 * (kern ? 1 : 1.2), 1);
    });

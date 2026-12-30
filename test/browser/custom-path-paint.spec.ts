import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const grouped of [false, true])
  for (const rotated of [false, true])
    for (const separate of [false, true])
      test(`custom outline paint: group=${grouped}, rotated=${rotated}, separate=${separate}`, async ({
        page,
      }) => {
        await page.goto('/test/browser/blank.html');
        await page.evaluate(
          async ({ grouped, rotated, separate }) => {
            const { parseXml } = await import('/src/parser/XmlParser.ts');
            const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
            const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
            const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
            const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
            const ns =
              'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
            const curve =
              '<a:moveTo><a:pt x="100" y="100"/></a:moveTo><a:cubicBezTo><a:pt x="20" y="100"/><a:pt x="50" y="50"/><a:pt x="100" y="0"/></a:cubicBezTo>';
            const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Outline"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm ${rotated ? 'rot="5400000"' : ''}><a:off x="285750" y="285750"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:custGeom><a:pathLst><a:path w="100" h="100" ${separate ? 'stroke="0"' : ''}>${curve}<a:close/></a:path>${separate ? `<a:path w="100" h="100" fill="none">${curve}</a:path>` : ''}</a:pathLst></a:custGeom><a:noFill/><a:ln w="57150"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:sp>`;
            const p = presentation();
            p.width = p.height = 320;
            p.slides[0].nodes = grouped
              ? [
                  parseGroupNode(
                    parseXml(
                      `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3048000" cy="3048000"/><a:chOff x="0" y="0"/><a:chExt cx="1524000" cy="1524000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                    ),
                  ),
                ]
              : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
            const h = renderSlide(p, p.slides[0]);
            document.body.style.margin = '0';
            h.element.id = 'paint-slide';
            document.body.append(h.element);
            await h.ready;
          },
          { grouped, rotated, separate },
        );
        const png = PNG.sync.read(await page.locator('#paint-slide').screenshot());
        const scale = grouped ? 2 : 1;
        const [x, y] = (rotated ? [80, 130] : [130, 80]).map((n) => n * scale);
        const offset = (y * png.width + x) * 4;
        expect([...png.data.subarray(offset, offset + 3)]).toEqual(
          separate ? [255, 255, 255] : [0, 0, 0],
        );
      });

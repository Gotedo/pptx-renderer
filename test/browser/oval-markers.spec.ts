import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const grouped of [false, true])
  for (const rotated of [false, true])
    test(`oval endpoint keeps independent extents: group=${grouped}, rotated=${rotated}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      await page.evaluate(
        async ({ grouped, rotated }) => {
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const p = presentation();
          const scale = grouped ? 2 : 1;
          p.width = p.height = 160 * scale;
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
          const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="oval"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm ${rotated ? 'rot="5400000"' : ''}><a:off x="285750" y="666750"/><a:ext cx="952500" cy="0"/></a:xfrm><a:prstGeom prst="line"/><a:ln w="76200"><a:solidFill><a:srgbClr val="DC1428"/></a:solidFill><a:headEnd type="oval" w="lg" len="sm"/></a:ln></p:spPr></p:sp>`;
          p.slides[0].nodes = grouped
            ? [
                parseGroupNode(
                  parseXml(
                    `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3048000" cy="3048000"/><a:chOff x="0" y="0"/><a:chExt cx="1524000" cy="1524000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                  ),
                ),
              ]
            : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
          const handle = renderSlide(p, p.slides[0]);
          document.body.style.margin = '0';
          handle.element.id = 'marker-slide';
          document.body.append(handle.element);
          await handle.ready;
          (window as any).__markerHandle = handle;
        },
        { grouped, rotated },
      );
      const png = PNG.sync.read(await page.locator('#marker-slide').screenshot());
      const scale = grouped ? 2 : 1;
      const pixel = (x: number, y: number) => [
        ...png.data.subarray(
          (y * scale * png.width + x * scale) * 4,
          (y * scale * png.width + x * scale) * 4 + 3,
        ),
      ];
      const [cx, cy] = rotated ? [80, 20] : [30, 70];
      const at = (along: number, across: number) =>
        rotated
          ? pixel(cx - across / scale, cy + along / scale)
          : pixel(cx + along / scale, cy + across / scale);
      expect(at(0, 18)).toEqual([220, 20, 40]);
      expect(at(-6, 0)).toEqual([220, 20, 40]);
      expect(at(-10, 0)).toEqual([255, 255, 255]);
      expect(at(0, 22)).toEqual([255, 255, 255]);
      await page.evaluate(() => (window as any).__markerHandle.dispose());
    });

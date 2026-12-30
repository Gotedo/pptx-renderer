import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const built of [false, true])
  for (const grouped of [false, true])
    for (const lazy of [false, true])
      for (const crop of [false, true]) {
        test(`vector EMF pixels, built=${built}, group=${grouped}, lazy=${lazy}, crop=${crop}`, async ({
          page,
        }) => {
          const errors: string[] = [];
          page.on('pageerror', (e) => errors.push(e.message));
          await page.goto('/test/browser/blank.html');
          await page.evaluate(
            async ({ built, grouped, lazy, crop }) => {
              const { parseXml } = await import('/src/parser/XmlParser.ts');
              const { parsePicNode } = await import('/src/model/nodes/PicNode.ts');
              const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
              const { renderSlide } = await import(
                built
                  ? '/dist/aiden0z-pptx-renderer.browser.es.js'
                  : '/src/renderer/SlideRenderer.ts'
              );
              const { presentation, vectorRectangleEmf } =
                await import('/test/fixtures/media-group-coverage.ts');
              const p = presentation();
              p.width = p.height = 240;
              const ns =
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
              const picture = `<p:pic><p:nvPicPr><p:cNvPr id="1" name="vector"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="vector"/>${crop ? '<a:srcRect l="50000"/>' : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>`;
              p.slides[0].nodes = grouped
                ? [
                    parseGroupNode(
                      parseXml(
                        `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2286000" cy="2286000"/><a:chOff x="0" y="0"/><a:chExt cx="1143000" cy="1143000"/></a:xfrm></p:grpSpPr>${picture}</p:grpSp>`,
                      ),
                    ),
                  ]
                : [parsePicNode(parseXml(`<p:spTree ${ns}>${picture}</p:spTree>`).child('pic'))];
              p.slides[0].rels.set('vector', { type: 'image', target: '../media/vector.emf' });
              const data = vectorRectangleEmf();
              if (lazy)
                p.mediaResolver = {
                  resolve: async () => ({ mediaPath: 'ppt/media/vector.emf', data }),
                };
              else p.media.set('ppt/media/vector.emf', data);
              const handle = renderSlide(p, p.slides[0], { pdfjs: false });
              handle.element.id = 'vector-slide';
              document.body.style.margin = '0';
              document.body.append(handle.element);
              await handle.ready;
              (window as any).__vectorHandle = handle;
            },
            { built, grouped, lazy, crop },
          );
          const image = page.locator('#vector-slide img');
          await expect(image).toHaveCount(1);
          const png = PNG.sync.read(await page.locator('#vector-slide').screenshot()),
            scale = grouped ? 2 : 1;
          const pixel = (x: number, y: number) => [
            ...png.data.subarray(
              (y * scale * png.width + x * scale) * 4,
              (y * scale * png.width + x * scale) * 4 + 3,
            ),
          ];
          expect(pixel(35, 60)).toEqual(crop ? [0, 0, 255] : [255, 0, 0]);
          expect(pixel(85, 60)).toEqual([0, 0, 255]);
          expect(pixel(5, 5)).toEqual([255, 255, 255]);
          expect(errors).toEqual([]);
          await page.evaluate(() => {
            (window as any).__vectorHandle.dispose();
            document.querySelector('#vector-slide')?.remove();
          });
        });
      }

import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const built of [false, true])
  for (const nested of [false, true])
    for (const mode of ['office', 'gdi', 'powerpoint-mac'] as const)
      for (const alignment of [0, 2, 6]) {
        test(`EMF fractional text ${mode}, align=${alignment}, built=${built}, nested=${nested}`, async ({
          page,
        }) => {
          await page.goto('/test/browser/blank.html');
          const placement = await page.evaluate(
            async ({ built, nested, mode, alignment }) => {
              const { renderSlide } = await import(
                built
                  ? '/dist/aiden0z-pptx-renderer.browser.es.js'
                  : '/src/renderer/SlideRenderer.ts'
              );
              const { parseXml } = await import('/src/parser/XmlParser.ts');
              const { parsePicNode } = await import('/src/model/nodes/PicNode.ts');
              const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
              const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
              const { vectorEmf, intRecord } = await import('/test/unit/helpers/vectorEmf.ts');
              const { underlineFont } = await import('/test/fixtures/underlineFont.ts');
              const p = presentation(),
                scale = nested ? 2 : 1;
              p.width = 640 * scale;
              p.height = 480 * scale;
              const ns =
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
              const pic = `<p:pic><p:nvPicPr><p:cNvPr id="1" name="fractional"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="vector"/>${nested ? '<a:srcRect b="50000"/>' : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6096000" cy="4572000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>`;
              p.slides[0].nodes = nested
                ? [
                    parseGroupNode(
                      parseXml(
                        `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="9144000"/><a:chOff x="0" y="0"/><a:chExt cx="6096000" cy="4572000"/></a:xfrm></p:grpSpPr>${pic}</p:grpSp>`,
                      ),
                    ),
                  ]
                : [parsePicNode(parseXml(`<p:spTree ${ns}>${pic}</p:spTree>`).child('pic'))];
              p.slides[0].rels.set('vector', { type: 'image', target: '../media/fractional.emf' });
              const data = vectorEmf({
                align: alignment,
                dx: [35, 35, 35, 35],
                height: -37,
                family: 'Own Underline Fixture',
                text: 'AgAg',
                records: [intRecord(24, 255)],
              });
              if (nested)
                p.mediaResolver = {
                  resolve: async () => ({ mediaPath: 'ppt/media/fractional.emf', data }),
                };
              else p.media.set('ppt/media/fractional.emf', data);
              const handle = renderSlide(p, p.slides[0], {
                pdfjs: false,
                metafileTextMetrics: mode,
                fontFaces: [{ family: 'Own Underline Fixture', source: underlineFont() }],
              });
              handle.element.id = 'fractional-slide';
              document.body.style.margin = '0';
              document.body.append(handle.element);
              await handle.ready;
              const svg = new DOMParser().parseFromString(
                await (await fetch(handle.element.querySelector('img')!.src)).text(),
                'image/svg+xml',
              );
              const text = [...svg.querySelectorAll('text')].find((n) => n.textContent === 'AgAg')!;
              (window as any).__fractionalHandle = handle;
              return {
                xCount: text.getAttribute('x')!.trim().split(/\s+/).length,
                anchor: text.getAttribute('text-anchor'),
                text: text.textContent,
              };
            },
            { built, nested, mode, alignment },
          );
          expect(placement).toEqual({
            xCount: mode === 'powerpoint-mac' ? 1 : 4,
            anchor:
              mode === 'powerpoint-mac' && alignment ? (alignment === 6 ? 'middle' : 'end') : null,
            text: 'AgAg',
          });
          const png = PNG.sync.read(await page.locator('#fractional-slide').screenshot()),
            scale = nested ? 2 : 1;
          let left = Infinity,
            right = -Infinity,
            count = 0;
          for (let y = 0; y < png.height; y++)
            for (let x = 0; x < png.width; x++) {
              const at = (y * png.width + x) * 4;
              if (png.data[at] > 180 && png.data[at + 1] < 60 && png.data[at + 2] < 60) {
                left = Math.min(left, x);
                right = Math.max(right, x);
                count++;
              }
            }
          expect(count).toBeGreaterThan(100);
          if (mode === 'powerpoint-mac') {
            const expectedLeft = 100 - (alignment === 6 ? 44.4 : alignment === 2 ? 88.8 : 0) + 1.85;
            expect(Math.abs(left / scale - expectedLeft)).toBeLessThan(2);
            expect((right - left) / scale).toBeGreaterThan(82);
            expect((right - left) / scale).toBeLessThan(88);
          } else if (alignment === 0) expect((right - left) / scale).toBeGreaterThan(120);
          await page.evaluate(() => {
            (window as any).__fractionalHandle.dispose();
            document.querySelector('#fractional-slide')?.remove();
          });
        });
      }

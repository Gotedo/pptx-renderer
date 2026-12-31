import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

// Match the native slide-capture runtime; GPU edge sampling can differ at ties.
test.use({ launchOptions: { args: ['--disable-gpu'] } });

for (const built of [false, true])
  for (const grouped of [false, true])
    for (const lazy of [false, true])
      for (const crop of [false, true]) {
        test(`EMF+ tiny transforms retain ink: built=${built}, group=${grouped}, lazy=${lazy}, crop=${crop}`, async ({
          page,
        }, testInfo) => {
          await page.goto('/test/browser/blank.html');
          const state = await page.evaluate(
            async ({ built, grouped, lazy, crop }) => {
              const { renderSlide } = await import(
                built
                  ? '/dist/aiden0z-pptx-renderer.browser.es.js'
                  : '/src/renderer/SlideRenderer.ts'
              );
              const { parseXml } = await import('/src/parser/XmlParser.ts');
              const { parsePicNode } = await import('/src/model/nodes/PicNode.ts');
              const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
              const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
              const { tinyTransformEmf } = await import('/test/fixtures/emfTinyTransform.ts');
              const output = [];
              const ns =
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
              for (const scale of [1, 0.0001]) {
                const p = presentation();
                p.width = p.height = grouped ? 480 : 240;
                const picture = `<p:pic><p:nvPicPr><p:cNvPr id="1" name="Own polyline"/><p:nvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="vector"/>${crop ? '<a:srcRect l="50000"/>' : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="1905000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>`;
                p.slides[0].nodes = grouped
                  ? [
                      parseGroupNode(
                        parseXml(
                          `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="4572000"/><a:chOff x="0" y="0"/><a:chExt cx="2286000" cy="2286000"/></a:xfrm></p:grpSpPr>${picture}</p:grpSp>`,
                        ),
                      ),
                    ]
                  : [parsePicNode(parseXml(`<p:spTree ${ns}>${picture}</p:spTree>`).child('pic'))];
                p.slides[0].rels.set('vector', {
                  type: 'image',
                  target: '../media/own-vector.emf',
                });
                const data = tinyTransformEmf(scale, grouped ? Math.PI / 12 : 0, crop);
                if (lazy)
                  p.mediaResolver = {
                    resolve: async () => ({ mediaPath: 'ppt/media/own-vector.emf', data }),
                  };
                else p.media.set('ppt/media/own-vector.emf', data);
                const handle = renderSlide(p, p.slides[0], {
                  metafileTextMetrics: 'powerpoint-mac',
                });
                handle.element.id = scale === 1 ? 'precision-reference' : 'precision-tiny';
                document.body.append(handle.element);
                await handle.ready;
                const image = handle.element.querySelector('img')!;
                await image.decode();
                await new Promise((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(resolve)),
                );
                output.push({
                  width: handle.element.clientWidth,
                  images: handle.element.querySelectorAll('img').length,
                  natural: [image.naturalWidth, image.naturalHeight],
                });
                (window as any).__precisionHandles ??= [];
                (window as any).__precisionHandles.push(handle);
              }
              return output;
            },
            { built, grouped, lazy, crop },
          );
          expect(state[0]).toEqual(state[1]);
          expect(state[0].images).toBe(1);
          const reference = PNG.sync.read(await page.locator('#precision-reference').screenshot());
          const tiny = PNG.sync.read(await page.locator('#precision-tiny').screenshot());
          expect([tiny.width, tiny.height]).toEqual([reference.width, reference.height]);
          let ink = 0,
            different = 0,
            max = 0;
          const differences: unknown[] = [];
          for (let i = 0; i < reference.data.length; i += 4) {
            if (reference.data[i] < 150 && reference.data[i + 1] < 150) ink++;
            let delta = 0;
            for (let c = 0; c < 3; c++)
              delta = Math.max(delta, Math.abs(reference.data[i + c] - tiny.data[i + c]));
            max = Math.max(max, delta);
            if (delta > 2) {
              different++;
              differences.push({
                x: (i / 4) % reference.width,
                y: Math.floor(i / 4 / reference.width),
                reference: [...reference.data.subarray(i, i + 3)],
                actual: [...tiny.data.subarray(i, i + 3)],
              });
            }
          }
          if (max > 3) {
            await testInfo.attach('reference', {
              body: PNG.sync.write(reference),
              contentType: 'image/png',
            });
            await testInfo.attach('tiny', { body: PNG.sync.write(tiny), contentType: 'image/png' });
            await testInfo.attach('pixel-differences', {
              body: JSON.stringify(differences),
              contentType: 'application/json',
            });
          }
          expect(ink).toBeGreaterThan(20);
          expect(different).toBeLessThan(4);
          expect(max).toBeLessThanOrEqual(3);
          await page.evaluate(() => {
            for (const h of (window as any).__precisionHandles) h.dispose();
          });
        });
      }

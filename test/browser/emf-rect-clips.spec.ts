import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const built of [false, true])
  for (const grouped of [false, true])
    for (const cropped of [false, true])
      for (const lazy of [false, true])
        for (const mode of ['office', 'powerpoint-mac'] as const) {
          test(`EMF rectangle coverage ${mode}, built=${built}, group=${grouped}, crop=${cropped}, lazy=${lazy}`, async ({
            page,
          }) => {
            await page.goto('/test/browser/blank.html');
            await page.evaluate(
              async ({ built, grouped, cropped, lazy, mode }) => {
                const { renderSlide } = await import(
                  built
                    ? '/dist/aiden0z-pptx-renderer.browser.es.js'
                    : '/src/renderer/SlideRenderer.ts'
                );
                const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
                const { parseXml } = await import('/src/parser/XmlParser.ts');
                const { parsePicNode } = await import('/src/model/nodes/PicNode.ts');
                const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
                const { vectorEmf, intRecord, emfRecord } =
                  await import('/test/unit/helpers/vectorEmf.ts');
                const p = presentation();
                p.width = p.height = grouped ? 200 : 100;
                const ns =
                  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
                const picture = `<p:pic><p:nvPicPr><p:cNvPr id="1" name="clip"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="clip"/>${cropped ? '<a:srcRect l="50000"/>' : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>`;
                p.slides[0].nodes = grouped
                  ? [
                      parseGroupNode(
                        parseXml(
                          `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="1905000"/><a:chOff x="0" y="0"/><a:chExt cx="952500" cy="952500"/></a:xfrm></p:grpSpPr>${picture}</p:grpSp>`,
                        ),
                      ),
                    ]
                  : [parsePicNode(parseXml(`<p:spTree ${ns}>${picture}</p:spTree>`).child('pic'))];
                const payload = new Uint8Array(92),
                  v = new DataView(payload.buffer);
                [0, 0, 639, 479, 0, 0, 640, 480, 0x00f00021].forEach((n, i) =>
                  v.setUint32(i * 4, n, true),
                );
                [1, 0, 0, 1, 0, 0].forEach((n, i) => v.setFloat32(44 + i * 4, n, true));
                const data = vectorEmf({
                  text: '',
                  records: [
                    intRecord(39, 3, 0, 221, 0),
                    intRecord(37, 3),
                    intRecord(30, 100, 100, 500, 400),
                    emfRecord(76, payload),
                  ],
                });
                p.slides[0].rels.set('clip', { type: 'image', target: '../media/clip.emf' });
                if (lazy)
                  p.mediaResolver = {
                    resolve: async () => ({ mediaPath: 'ppt/media/clip.emf', data }),
                  };
                else p.media.set('ppt/media/clip.emf', data);
                const handle = renderSlide(p, p.slides[0], {
                  pdfjs: false,
                  metafileTextMetrics: mode,
                });
                handle.element.id = 'clip-slide';
                document.body.style.margin = '0';
                document.body.append(handle.element);
                await handle.ready;
                (window as any).__clipHandle = handle;
              },
              { built, grouped, cropped, lazy, mode },
            );
            const png = PNG.sync.read(await page.locator('#clip-slide').screenshot());
            const extent = grouped ? 200 : 100;
            const fullWidth = cropped ? extent * 2 : extent;
            const offset = cropped ? extent : 0;
            const physicalWidth = (16933 * 960) / 25400;
            const right = Math.min(
              extent - 1,
              Math.ceil((((500 * fullWidth) / physicalWidth) * 639) / 640) - 1 - offset,
            );
            const top = Math.floor((((100 * extent) / 480) * 479) / 480);
            const at = ((top + 5) * png.width + right) * 4;
            if (mode === 'powerpoint-mac')
              expect([...png.data.subarray(at, at + 3)]).toEqual([221, 0, 0]);
            else expect(png.data[at + 1]).toBeGreaterThan(0);
            await page.evaluate(() => {
              (window as any).__clipHandle.dispose();
              document.querySelector('#clip-slide')?.remove();
            });
          });
        }

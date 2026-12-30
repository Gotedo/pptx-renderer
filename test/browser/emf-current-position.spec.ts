import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const updateCp of [false, true])
  for (const built of [false, true])
    for (const grouped of [false, true])
      for (const lazy of [false, true])
        for (const cropped of [false, true])
          for (const mode of ['office', 'gdi', 'powerpoint-mac'] as const) {
            test(`EMF CP placement ${mode}, cp=${updateCp}, built=${built}, group=${grouped}, lazy=${lazy}, crop=${cropped}`, async ({
              page,
            }) => {
              await page.goto('/test/browser/blank.html');
              const position = await page.evaluate(
                async ({ updateCp, built, grouped, lazy, cropped, mode }) => {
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
                  const p = presentation();
                  const scale = grouped ? 2 : 1;
                  p.width = 640 * scale;
                  p.height = 480 * scale;
                  const ns =
                    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
                  const picture = `<p:pic><p:nvPicPr><p:cNvPr id="1" name="CP"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="vector"/>${cropped ? '<a:srcRect b="50000"/>' : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6096000" cy="4572000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>`;
                  p.slides[0].nodes = grouped
                    ? [
                        parseGroupNode(
                          parseXml(
                            `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="9144000"/><a:chOff x="0" y="0"/><a:chExt cx="6096000" cy="4572000"/></a:xfrm></p:grpSpPr>${picture}</p:grpSp>`,
                          ),
                        ),
                      ]
                    : [
                        parsePicNode(
                          parseXml(`<p:spTree ${ns}>${picture}</p:spTree>`).child('pic'),
                        ),
                      ];
                  p.slides[0].rels.set('vector', { type: 'image', target: '../media/cp.emf' });
                  const data = vectorEmf({
                    align: updateCp ? 1 : 0,
                    dx: [35, 35],
                    family: 'Own Underline Fixture',
                    text: 'Ag',
                    records: [intRecord(24, 255)],
                  });
                  if (lazy)
                    p.mediaResolver = {
                      resolve: async () => ({ mediaPath: 'ppt/media/cp.emf', data }),
                    };
                  else p.media.set('ppt/media/cp.emf', data);
                  const handle = renderSlide(p, p.slides[0], {
                    pdfjs: false,
                    metafileTextMetrics: mode,
                    fontFaces: [{ family: 'Own Underline Fixture', source: underlineFont() }],
                  });
                  handle.element.id = 'cp-slide';
                  document.body.style.margin = '0';
                  document.body.append(handle.element);
                  await handle.ready;
                  const svg = new DOMParser().parseFromString(
                    await (await fetch(handle.element.querySelector('img')!.src)).text(),
                    'image/svg+xml',
                  );
                  const text = [...svg.querySelectorAll('text')].find(
                    (n) => n.textContent === 'Ag',
                  )!;
                  (window as any).__cpHandle = handle;
                  return { x: parseFloat(text.getAttribute('x')!), text: text.textContent };
                },
                { updateCp, built, grouped, lazy, cropped, mode },
              );
              expect(position).toEqual({
                x: updateCp ? (mode === 'powerpoint-mac' ? 120 : 20) : 100,
                text: 'Ag',
              });
              const png = PNG.sync.read(await page.locator('#cp-slide').screenshot());
              const pixels: { x: number; y: number }[] = [];
              for (let y = 0; y < png.height; y++)
                for (let x = 0; x < png.width; x++) {
                  const i = (y * png.width + x) * 4;
                  if (png.data[i] > 180 && png.data[i + 1] < 60 && png.data[i + 2] < 60)
                    pixels.push({ x, y });
                }
              expect(pixels.length).toBeGreaterThan(100);
              const scale = grouped ? 2 : 1;
              const left = Math.min(...pixels.map((p) => p.x));
              expect(
                Math.abs(left / scale - (updateCp ? (mode === 'powerpoint-mac' ? 122 : 22) : 102)),
              ).toBeLessThanOrEqual(2);
              const right = Math.max(...pixels.map((p) => p.x));
              const inkWidth = (right - left) / scale;
              if (mode === 'powerpoint-mac') expect(inkWidth).toBeLessThan(50);
              else expect(inkWidth).toBeGreaterThan(50);
              const top = Math.min(...pixels.map((p) => p.y)) / scale / (cropped ? 2 : 1);
              expect(top).toBeGreaterThan(updateCp ? (mode === 'powerpoint-mac' ? 160 : 10) : 140);
              expect(top).toBeLessThan(updateCp ? (mode === 'powerpoint-mac' ? 220 : 80) : 210);
              await page.evaluate(() => {
                (window as any).__cpHandle.dispose();
                document.querySelector('#cp-slide')?.remove();
              });
            });
          }

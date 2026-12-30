import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const density of [1, 2]) {
  test.describe(`axis line paint DPR ${density}`, () => {
    test.use({ deviceScaleFactor: density });
    for (const built of [false, true])
      for (const parent of ['none', 'scaled', 'flipped', 'rotated'])
        for (const vertical of [false, true])
          for (const width of density === 1 ? [1, 2, 3, 8] : [8]) {
            test(`built=${built}, parent=${parent}, vertical=${vertical}, width=${width}`, async ({
              page,
            }) => {
              await page.goto('/test/browser/blank.html');
              const data = await page.evaluate(
                async ({ built, parent, vertical, width }) => {
                  const { renderSlide } = await import(
                    built
                      ? '/dist/aiden0z-pptx-renderer.browser.es.js'
                      : '/src/renderer/SlideRenderer.ts'
                  );
                  const { parseXml } = await import('/src/parser/XmlParser.ts');
                  const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
                  const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
                  const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
                  const ns =
                    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                  const p = presentation();
                  p.width = p.height = 500;
                  const shape = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="1" name="axis"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="191452" y="191452"/><a:ext cx="${vertical ? 0 : 1143000}" cy="${vertical ? 1143000 : 0}"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${width * 9525}" cap="flat"><a:solidFill><a:srgbClr val="DC1428"/></a:solidFill></a:ln></p:spPr></p:cxnSp>`;
                  p.slides[0].nodes =
                    parent === 'none'
                      ? [
                          parseShapeNode(
                            parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('cxnSp'),
                          ),
                        ]
                      : [
                          parseGroupNode(
                            parseXml(
                              `<p:grpSp ${ns}><p:nvGrpSpPr><p:cNvPr id="2" name="parent"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm ${parent === 'flipped' ? 'flipH="1" flipV="1"' : parent === 'rotated' ? 'rot="900000"' : ''}><a:off x="144780" y="144780"/><a:ext cx="3048000" cy="3048000"/><a:chOff x="0" y="0"/><a:chExt cx="1524000" cy="1524000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                            ),
                          ),
                        ];
                  const handle = renderSlide(p, p.slides[0]);
                  handle.element.id = 'axis-slide';
                  document.body.style.margin = '0';
                  document.body.append(handle.element);
                  await handle.ready;
                  const path = [...handle.element.querySelectorAll('svg > path')].find(
                    (e) => e.getAttribute('stroke-width') === String(width),
                  ) as SVGPathElement;
                  const b = path.getBBox(),
                    ctm = path.getScreenCTM()!,
                    point = new DOMPoint(b.x + b.width / 2, b.y + b.height / 2).matrixTransform(
                      ctm,
                    );
                  const root = handle.element.getBoundingClientRect();
                  (window as any).__axisHandle = handle;
                  return {
                    d: path.getAttribute('d'),
                    x: point.x - root.x,
                    y: point.y - root.y,
                    hint: path.getAttribute('shape-rendering'),
                    strokeWidth: path.getAttribute('stroke-width'),
                  };
                },
                { built, parent, vertical, width },
              );
              expect(data.strokeWidth).toBe(String(width));
              expect(data.hint).toBeNull();
              const png = PNG.sync.read(await page.locator('#axis-slide').screenshot());
              let solid = 0,
                partial = 0;
              const sampleX = Math.round(data.x * density),
                sampleY = Math.round(data.y * density);
              for (let k = 0; k < (vertical ? png.width : png.height); k++) {
                const x = vertical ? k : sampleX,
                  y = vertical ? sampleY : k,
                  at = (y * png.width + x) * 4;
                const r = png.data[at],
                  g = png.data[at + 1],
                  b = png.data[at + 2];
                if (r === 220 && g === 20 && b === 40) solid++;
                  else if (r > g && r > b) partial++;
              }
              if (parent === 'rotated') {
                expect(data.d).toContain('0.5');
                expect(solid + partial).toBeGreaterThan(0);
                expect(partial).toBeGreaterThan(0);
              } else {
                expect(solid).toBe(width * density);
                expect(partial).toBe(0);
                if (width % 2 === 0) expect(data.d).not.toContain('0.5');
                else expect(data.d).toContain('0.5');
              }
              await page.evaluate(() => {
                (window as any).__axisHandle.dispose();
                document.querySelector('#axis-slide')?.remove();
              });
            });
          }
  });
}

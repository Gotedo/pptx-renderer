import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

function longestRedLine(
  bytes: Buffer,
  rects: { x: number; y: number; width: number; height: number }[],
) {
  const im = PNG.sync.read(bytes);
  let best = 0;
  for (const r of rects) {
    for (
      let y = Math.max(0, Math.floor(r.y));
      y < Math.min(im.height, Math.ceil(r.y + r.height));
      y++
    ) {
      let length = 0;
      for (
        let x = Math.max(0, Math.ceil(r.x));
        x < Math.min(im.width, Math.floor(r.x + r.width));
        x++
      ) {
        const at = (y * im.width + x) * 4;
        if (im.data[at] - im.data[at + 1] > 80 && im.data[at] - im.data[at + 2] > 70)
          best = Math.max(best, ++length);
        else length = 0;
      }
    }
  }
  return best;
}

for (const grouped of [false, true])
  for (const size of [20, 36])
    for (const fit of ['noAutofit', 'normAutofit fontScale="92500"'])
      for (const wrap of ['square', 'none'])
        for (const clip of [false, true])
          for (const bold of [false, true])
            test(`authored underline: group=${grouped}, size=${size}, fit=${fit}, wrap=${wrap}, clip=${clip}, bold=${bold}`, async ({
              page,
            }) => {
              await page.goto('/test/browser/blank.html');
              const result = await page.evaluate(
                async ({ grouped, size, fit, wrap, clip, bold }) => {
                  document.body.style.textUnderlineOffset = '25px';
                  document.body.style.textUnderlinePosition = 'under';
                  const { parseXml } = await import('/src/parser/XmlParser.ts');
                  const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
                  const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
                  const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
                  const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
                  const { underlineFont } = await import('/test/fixtures/underlineFont.ts');
                  const ns =
                    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                  const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Underline"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" anchor="${clip ? 'b' : 'ctr'}" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:buNone/></a:pPr><a:r><a:rPr sz="${size * 100}" b="${bold ? 1 : 0}" u="sng"><a:solidFill><a:srgbClr val="DC1428"/></a:solidFill><a:latin typeface="Own Underline Fixture"/></a:rPr><a:t>Agp gap Agp gap</a:t></a:r></a:p></p:txBody></p:sp>`;
                  const p = presentation();
                  p.width = 1280;
                  p.height = 720;
                  p.slides[0].nodes = grouped
                    ? [
                        parseGroupNode(
                          parseXml(
                            `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="7620000" cy="5715000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                          ),
                        ),
                      ]
                    : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
                  const h = renderSlide(p, p.slides[0], {
                    fontFaces: [{ family: 'Own Underline Fixture', source: underlineFont() }],
                  });
                  document.body.append(h.element);
                  await h.ready;
                  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                  (window as any).__underlineHandle = h;
                  h.element.id = 'underline-slide';
                  const run = [...h.element.querySelectorAll('span')].find(
                    (e) => e.textContent === 'Agp gap Agp gap',
                  )!;
                  run.id = 'underline-run';
                  const frame = run.parentElement!.parentElement!.getBoundingClientRect(),
                    root = h.element.getBoundingClientRect();
                  const range = document.createRange();
                  range.selectNodeContents(run);
                  const rects = [...range.getClientRects()]
                    .map((r) => ({
                      x: Math.max(r.x, clip ? frame.x : 0) - root.x,
                      y: Math.max(r.y, clip ? frame.y : 0) - root.y,
                      width:
                        Math.min(r.right, clip ? frame.right : Infinity) -
                        Math.max(r.x, clip ? frame.x : 0),
                      height:
                        Math.min(r.bottom, clip ? frame.bottom : Infinity) -
                        Math.max(r.y, clip ? frame.y : 0),
                    }))
                    .filter((r) => r.width > 0 && r.height > 0);
                  const css = getComputedStyle(run);
                  return {
                    position: css.textUnderlinePosition,
                    thickness: css.textDecorationThickness,
                    skip: css.textDecorationSkipInk,
                    rects,
                  };
                },
                { grouped, size, fit, wrap, clip, bold },
              );
              expect(result.position).toBe('from-font');
              expect(result.thickness).toBe('from-font');
              expect(result.skip).toBe('none');
              const target = page.locator('#underline-slide');
              const continuous = await target.screenshot();
              const before = await page.locator('#underline-run').boundingBox();
              await page
                .locator('#underline-run')
                .evaluate((e) => (e.style.textDecorationSkipInk = 'auto'));
              const skipped = await target.screenshot();
              expect(await page.locator('#underline-run').boundingBox()).toEqual(before);
              const nativeLine = longestRedLine(continuous, result.rects),
                browserLine = longestRedLine(skipped, result.rects);
              expect(nativeLine).toBeGreaterThan(browserLine);
              expect(nativeLine).toBeGreaterThan(Math.max(...result.rects.map((r) => r.width)) - 3);
              await page.evaluate(() => {
                const h = (window as any).__underlineHandle;
                h.dispose();
                h.element.remove();
              });
            });

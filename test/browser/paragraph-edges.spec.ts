import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const soft of [false, true])
    for (const anchor of ['t', 'b'])
      test(`paragraph-edge leading: group=${grouped}, soft=${soft}, anchor=${anchor}`, async ({
        page,
      }) => {
        await page.goto('/test/browser/blank.html');
        const result = await page.evaluate(
          async ({ grouped, soft, anchor }) => {
            const { parseXml } = await import('/src/parser/XmlParser.ts');
            const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
            const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
            const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
            const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
            const ns =
              'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
            const run =
              '<a:r><a:rPr sz="2000"><a:latin typeface="Arial"/></a:rPr><a:t>Ag</a:t></a:r>';
            const pPr = '<a:pPr><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:buNone/></a:pPr>';
            const paragraphs = soft
              ? `<a:p>${pPr}${run}<a:br><a:rPr sz="2000"><a:latin typeface="Arial"/></a:rPr></a:br>${run}</a:p>`
              : `<a:p>${pPr}${run}</a:p><a:p>${pPr}${run}</a:p>`;
            const shapes = [false, true].map(
              (edges, i) =>
                `<p:sp><p:nvSpPr><p:cNvPr id="${i + 1}" name="edge${i}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${i * 2857500}" y="0"/><a:ext cx="2667000" cy="2667000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${anchor}" spcFirstLastPara="${edges ? 1 : 0}" wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`,
            );
            const p = presentation();
            p.width = 1200;
            p.height = 600;
            p.slides[0].nodes = grouped
              ? [
                  parseGroupNode(
                    parseXml(
                      `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="11430000" cy="5334000"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="2667000"/></a:xfrm></p:grpSpPr>${shapes.join('')}</p:grpSp>`,
                    ),
                  ),
                ]
              : shapes.map((s) =>
                  parseShapeNode(parseXml(`<p:spTree ${ns}>${s}</p:spTree>`).child('sp')),
                );
            const h = renderSlide(p, p.slides[0]);
            document.body.style.fontFamily = 'Arial';
            document.body.append(h.element);
            await h.ready;
            const runs = [...h.element.querySelectorAll('span')].filter(
              (e) => e.textContent === 'Ag',
            );
            const ys = runs.map((e) => e.getBoundingClientRect().y);
            const margins = runs.map((e) => getComputedStyle(e.parentElement!).marginBottom);
            const canvas = document.createElement('canvas').getContext('2d')!;
            canvas.font = '20pt Arial';
            // Native percentage cells use 1.2em, trimming the surplus below the
            // resolved font's descent rather than half a CSS 1.19em line gap.
            const trim = Math.max(
              0,
              ((20 * 4) / 3) * 1.2 * 1.5 * 0.25 - canvas.measureText('AgQp').fontBoundingBoxDescent,
            );
            h.dispose();
            h.element.remove();
            return { ys, margins, trim };
          },
          { grouped, soft, anchor },
        );
        expect(result.ys).toHaveLength(4);
        const expected = anchor === 'b' ? result.trim : 0;
        expect(result.ys[0] - result.ys[2]).toBeCloseTo(expected, 1);
        expect(result.ys[1] - result.ys[3]).toBeCloseTo(expected, 1);
        expect(parseFloat(result.margins[1])).toBeCloseTo(-result.trim, 4);
        expect(result.margins[3]).toBe('0px');
      });

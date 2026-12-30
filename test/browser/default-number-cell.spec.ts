import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit'])
    for (const bold of [false, true])
      for (const wrap of ['square', 'none'])
        for (const clip of [false, true])
          test(`numbered source font: group=${grouped}, fit=${fit}, bold=${bold}, wrap=${wrap}, clip=${clip}`, async ({
            page,
          }) => {
            await page.goto('/test/browser/blank.html');
            const result = await page.evaluate(
              async ({ grouped, fit, bold, wrap, clip }) => {
                const { parseXml } = await import('/src/parser/XmlParser.ts');
                const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
                const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
                const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
                const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
                const { legacyKerningFont } = await import('/test/fixtures/legacyKerningFont.ts');
                const ns =
                  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                const paragraphs = Array.from(
                  { length: 4 },
                  (_, i) =>
                    `<a:p><a:pPr marL="457200" indent="-457200"><a:spcBef><a:spcPts val="300"/></a:spcBef><a:spcAft><a:spcPts val="300"/></a:spcAft><a:buFont typeface="Arial"/><a:buAutoNum type="arabicParenR"/><a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr b="${bold ? 1 : 0}"/><a:t>AgQp item ${i + 1} with words that may wrap</a:t></a:r></a:p>`,
                ).join('');
                const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Numbered text"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
                const p = presentation();
                p.width = 1200;
                p.height = 800;
                p.slides[0].nodes = grouped
                  ? [
                      parseGroupNode(
                        parseXml(
                          `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="7620000" cy="5715000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                        ),
                      ),
                    ]
                  : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
                document.body.style.fontFamily = 'monospace';
                const h = renderSlide(p, p.slides[0], {
                  fontFaces: [
                    {
                      family: 'Tall UI Fixture',
                      source: legacyKerningFont(),
                      descriptors: {
                        ascentOverride: '180%',
                        descentOverride: '40%',
                        lineGapOverride: '0%',
                      },
                    },
                  ],
                });
                document.body.append(h.element);
                await h.ready;
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const spans = [...h.element.querySelectorAll('span')].filter((s) =>
                  s.textContent?.startsWith('AgQp'),
                );
                const measure = () =>
                  spans.map((s) => {
                    const r = s.getBoundingClientRect(),
                      para = s.parentElement!,
                      marker = para.firstElementChild as HTMLElement;
                    return {
                      x: r.x,
                      y: r.y,
                      width: r.width,
                      height: r.height,
                      font: getComputedStyle(para).fontFamily,
                      line: getComputedStyle(para).lineHeight,
                      weight: getComputedStyle(marker).fontWeight,
                      marker: marker.textContent?.trim(),
                    };
                  });
                const normal = measure();
                document.body.style.fontFamily = 'Tall UI Fixture';
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const tall = measure();
                h.dispose();
                h.element.remove();
                return { normal, tall };
              },
              { grouped, fit, bold, wrap, clip },
            );
            expect(result.normal).toHaveLength(4);
            expect(result.tall).toEqual(result.normal);
            result.normal.forEach((p, i) => {
              expect(p.font).toContain('Arial');
              expect(parseFloat(p.line)).toBeCloseTo(32, 1);
              expect(p.weight).toBe(bold ? '700' : '400');
              expect(p.marker).toBe(`${i + 1})`);
            });
          });

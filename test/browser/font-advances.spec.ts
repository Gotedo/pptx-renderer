import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'normAutofit fontScale="92500"'])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        for (const anchor of ['t', 'ctr', 'b'])
          test(`native advance shaping: group=${grouped}, fit=${fit}, wrap=${wrap}, clip=${clip}, anchor=${anchor}`, async ({
            page,
          }) => {
            await page.goto('/test/browser/blank.html');
            const result = await page.evaluate(
              async ({ grouped, fit, wrap, clip, anchor }) => {
                const { parseXml } = await import('/src/parser/XmlParser.ts');
                const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
                const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
                const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
                const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
                const { legacyKerningFont } = await import('/test/fixtures/legacyKerningFont.ts');
                const ns =
                  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                const paragraph =
                  '<a:p><a:pPr><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:buNone/><a:defRPr sz="2050"><a:latin typeface="Advance Fixture"/></a:defRPr></a:pPr><a:r><a:rPr b="0" kern="100"/><a:t>AVAVAV </a:t></a:r><a:r><a:rPr b="1" i="1" u="sng"><a:highlight><a:srgbClr val="FFFF00"/></a:highlight></a:rPr><a:t>AV AV AV AV AV AV AV AV</a:t></a:r><a:br/><a:r><a:t>AV AV</a:t></a:r></a:p>';
                const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Advance test"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" anchor="${anchor}" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/>${paragraph}${paragraph}</p:txBody></p:sp>`;
                const p = presentation();
                p.slides[0].nodes = grouped
                  ? [
                      parseGroupNode(
                        parseXml(
                          `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="7620000" cy="5715000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                        ),
                      ),
                    ]
                  : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
                const fontFaces = [{ family: 'Advance Fixture', source: legacyKerningFont() }];
                const h = renderSlide(p, p.slides[0], { fontFaces });
                const other = renderSlide(p, p.slides[0], { fontFaces });
                document.body.append(h.element, other.element);
                await Promise.all([h.ready, other.ready]);
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const run = [...h.element.querySelectorAll('span')].find(
                  (e) => e.textContent === 'AVAVAV ',
                )!;
                const para = run.parentElement!;
                const scale =
                  para.getBoundingClientRect().width / parseFloat(getComputedStyle(para).width);
                const n = run.firstChild!;
                const positions = Array.from({ length: 6 }, (_, i) => {
                  const range = document.createRange();
                  range.setStart(n, i);
                  range.setEnd(n, i + 1);
                  return range.getBoundingClientRect().x / scale;
                });
                const family = run.style.fontFamily,
                  size = parseFloat(getComputedStyle(run).fontSize) * 0.75;
                const variants = () =>
                  [...document.fonts].filter((f) => f.family.startsWith('__pptxAdvance')).length;
                const before = variants();
                h.dispose();
                h.element.remove();
                const shared = variants();
                other.dispose();
                other.element.remove();
                return { family, size, positions, before, shared, after: variants() };
              },
              { grouped, fit, wrap, clip, anchor },
            );
            expect(result.family).toContain('__pptxAdvance');
            expect(result.family).toContain('Advance Fixture');
            const points = fit.startsWith('norm') ? 19 : 20.5;
            expect(result.size).toBeCloseTo(points, 3);
            const roundedUnits = Math.round(((Math.round(0.6 * points * 8) / 8) * 1000) / points);
            const kernedAdvance = ((roundedUnits - 200) * points * 4) / 3000;
            const plainAdvance = (roundedUnits * points * 4) / 3000;
            expect(result.positions[1] - result.positions[0]).toBeCloseTo(kernedAdvance, 1);
            expect(result.positions[2] - result.positions[1]).toBeCloseTo(plainAdvance, 1);
            expect(result.before).toBeGreaterThan(0);
            expect(result.shared).toBe(result.before);
            expect(result.after).toBe(0);
          });

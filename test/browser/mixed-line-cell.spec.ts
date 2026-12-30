import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        for (const anchor of ['t', 'ctr', 'b'])
          test(`mixed line cells: group=${grouped}, fit=${fit}, wrap=${wrap}, clip=${clip}, anchor=${anchor}`, async ({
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
                const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Mixed text"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${anchor}" wrap="${wrap}" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:buNone/><a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr sz="2400" b="1"/><a:t>AgQp </a:t></a:r><a:r><a:rPr sz="2000" b="0"/><a:t>body</a:t></a:r><a:br><a:rPr sz="2000"/></a:br><a:r><a:rPr sz="2000" b="0"/><a:t>Later words wrap across several narrow lines and preserve their own small line cells.</a:t></a:r></a:p></p:txBody></p:sp>`;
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
                const handle = renderSlide(p, p.slides[0], {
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
                document.body.append(handle.element);
                await handle.ready;
                const settle = () =>
                  new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                await settle();
                const large = [...handle.element.querySelectorAll('span')].find(
                  (s) => s.textContent === 'AgQp ',
                )!;
                const paragraph = large.parentElement!;
                const spans = [...paragraph.children] as HTMLElement[];
                const inspect = () => {
                  const rect = paragraph.getBoundingClientRect();
                  const scale = rect.width / parseFloat(getComputedStyle(paragraph).width);
                  const baseline = (span: HTMLElement) => {
                    const probe = document.createElement('span');
                    probe.style.cssText =
                      'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
                    span.prepend(probe);
                    const y = (probe.getBoundingClientRect().top - rect.top) / scale;
                    probe.remove();
                    return y;
                  };
                  return {
                    font: paragraph.style.fontSize,
                    line: paragraph.style.lineHeight,
                    baselines: [baseline(spans[0]), baseline(spans[1]), baseline(spans[3])],
                    lines: spans.map((s) => parseFloat(s.style.lineHeight)),
                    sizes: spans.map((s) => s.style.fontSize),
                    width: rect.width,
                    height: rect.height,
                    paint: spans.map((s) => s.getBoundingClientRect().toJSON()),
                  };
                };
                const normal = inspect();
                document.body.style.fontFamily = 'Tall UI Fixture';
                await settle();
                const tall = inspect();
                const probes = document.querySelectorAll(
                  'span[aria-hidden="true"][style*="-100000px"]',
                ).length;
                handle.dispose();
                handle.element.remove();
                return { normal, tall, probes };
              },
              { grouped, fit, wrap, clip, anchor },
            );
            expect(result.normal).toEqual(result.tall);
            expect(result.normal.font).toBe('0px');
            expect(result.normal.line).toBe('0');
            expect(result.normal.sizes).toEqual(['24pt', '20pt', '20pt', '20pt']);
            expect(result.normal.lines[0]).toBeCloseTo(42.24, 2);
            expect(result.normal.lines[3]).toBeCloseTo(35.2, 2);
            expect(result.normal.baselines[0]).toBeCloseTo(result.normal.baselines[1], 1);
            expect(result.normal.baselines[2] - result.normal.baselines[0]).toBeCloseTo(36.96, 1);
            expect(result.probes).toBe(0);
          });

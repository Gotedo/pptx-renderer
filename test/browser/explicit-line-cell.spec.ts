import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        for (const end of ['none', 'matching', 'inherited', 'smaller'])
          test(`explicit percentage line cell: group=${grouped}, fit=${fit}, wrap=${wrap}, clip=${clip}, end=${end}`, async ({
            page,
          }) => {
            await page.goto('/test/browser/blank.html');
            const result = await page.evaluate(
              async ({ grouped, fit, wrap, clip, end }) => {
                const { parseXml } = await import('/src/parser/XmlParser.ts');
                const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
                const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
                const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
                const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
                const { legacyKerningFont } = await import('/test/fixtures/legacyKerningFont.ts');
                const ns =
                  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                const props =
                  '<a:pPr><a:lnSpc><a:spcPct val="110000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/><a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr>';
                const terminal =
                  end === 'none'
                    ? ''
                    : end === 'smaller'
                      ? '<a:br><a:rPr sz="1200"/></a:br><a:endParaRPr sz="1200"/>'
                      : `<a:br/>${end === 'matching' ? '<a:endParaRPr sz="2000" b="0"/>' : ''}`;
                const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Explicit line cell"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/><a:p>${props}<a:r><a:rPr b="1"/><a:t>AgQp</a:t></a:r><a:r><a:rPr b="0"/><a:t> plain words that wrap in a narrow box</a:t></a:r><a:br/><a:r><a:rPr i="1"/><a:t>Italic line</a:t></a:r>${terminal}</a:p><a:p>${props}<a:r><a:t>Final line</a:t></a:r></a:p></p:txBody></p:sp>`;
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
                const bold = [...h.element.querySelectorAll('span')].find(
                  (s) => s.textContent === 'AgQp',
                )!;
                const paragraph = bold.parentElement!;
                const plain = [...paragraph.querySelectorAll('span')].find((s) =>
                  s.textContent?.startsWith(' plain'),
                )!;
                const measure = () =>
                  [...h.element.querySelectorAll('span')]
                    .filter((s) => s.firstChild?.nodeType === Node.TEXT_NODE)
                    .map((s) => {
                      const r = s.getBoundingClientRect();
                      return {
                        text: s.textContent,
                        x: r.x,
                        y: r.y,
                        width: r.width,
                        height: r.height,
                      };
                    });
                const normal = measure();
                document.body.style.fontFamily = 'Tall UI Fixture';
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const tall = measure();
                const probe = document.createElement('span');
                probe.style.cssText =
                  'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
                bold.prepend(probe);
                const paragraphBounds = paragraph.getBoundingClientRect();
                const scale =
                  paragraphBounds.height / parseFloat(getComputedStyle(paragraph).height);
                const baseline = (probe.getBoundingClientRect().top - paragraphBounds.top) / scale;
                probe.remove();
                const terminalSpan = paragraph.lastElementChild as HTMLElement;
                const baselineAt = (element: HTMLElement) => {
                  element.prepend(probe);
                  const baseline = probe.getBoundingClientRect().top / scale;
                  probe.remove();
                  return baseline;
                };
                const italic = [...paragraph.querySelectorAll('span')].find(
                  (s) => s.textContent === 'Italic line',
                )!;
                const next = [...h.element.querySelectorAll('span')].find(
                  (s) => s.textContent === 'Final line',
                )!;
                const terminalBaseline = baselineAt(terminalSpan);
                const terminalDelta = terminalBaseline - baselineAt(italic);
                const nextDelta = baselineAt(next) - terminalBaseline;
                const result = {
                  normal,
                  tall,
                  terminalDelta,
                  nextDelta,
                  terminalSize: terminalSpan.style.fontSize,
                  baseline,
                  line: parseFloat(getComputedStyle(paragraph).lineHeight),
                  regularWeight: getComputedStyle(plain).fontWeight,
                  top: bold.style.top,
                  probes: document.querySelectorAll('span[aria-hidden="true"][style*="-100000px"]')
                    .length,
                };
                h.dispose();
                h.element.remove();
                return result;
              },
              { grouped, fit, wrap, clip, end },
            );
            if (end === 'smaller') {
              expect(result.top).toBe('');
              expect(result.terminalSize).toBe('12pt');
              expect(result.probes).toBe(0);
              return;
            }
            if (end !== 'none') {
              expect(result.terminalSize).toBe('20pt');
              expect(result.terminalDelta).toBeCloseTo(35.2, 1);
              expect(result.nextDelta).toBeCloseTo(35.2, 1);
            }
            expect(result.line).toBeCloseTo(35.2, 1);
            expect(result.baseline).toBeCloseTo(26.4, 1);
            expect(result.regularWeight).toBe('400');
            expect(result.tall).toEqual(result.normal);
            expect(result.probes).toBe(0);
          });

import { expect, test } from '@playwright/test';

for (const built of [false, true])
  for (const grouped of [false, true])
    for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
      for (const wrap of ['square', 'none'])
        for (const spacing of ['119000', '100000', 'points']) {
          test(`inherited line cell: built=${built}, group=${grouped}, fit=${fit}, wrap=${wrap}, spacing=${spacing}`, async ({
            page,
          }) => {
            await page.goto('/test/browser/blank.html');
            const result = await page.evaluate(
              async ({ built, grouped, fit, wrap, spacing }) => {
                const { renderSlide } = await import(
                  built
                    ? '/dist/aiden0z-pptx-renderer.browser.es.js'
                    : '/src/renderer/SlideRenderer.ts'
                );
                const { parseXml } = await import('/src/parser/XmlParser.ts');
                const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
                const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
                const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
                const { legacyKerningFont } = await import('/test/fixtures/legacyKerningFont.ts');
                const ns =
                  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                const percentage = `<a:lnSpc><a:spcPct val="${spacing === 'points' ? '119000' : spacing}"/></a:lnSpc>`;
                const override =
                  spacing === 'points' ? '<a:lnSpc><a:spcPts val="3000"/></a:lnSpc>' : '';
                const handles = [];
                document.body.style.fontFamily = 'monospace';
                for (const origin of ['direct', 'list', 'presentation']) {
                  const p = presentation();
                  p.width = 800;
                  p.height = 800;
                  if (origin === 'presentation')
                    p.defaultTextStyle = parseXml(
                      `<a:defaultTextStyle ${ns}><a:lvl1pPr>${percentage}</a:lvl1pPr></a:defaultTextStyle>`,
                    );
                  const props = `<a:pPr>${override || (origin === 'direct' ? percentage : '')}<a:spcBef><a:spcPts val="600"/></a:spcBef><a:spcAft><a:spcPts val="600"/></a:spcAft><a:buNone/><a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr>`;
                  const paragraphs = `<a:p>${props}<a:r><a:rPr b="1"/><a:t>AgQp </a:t></a:r><a:r><a:rPr b="0"/><a:t>plain words that wrap in this narrow box</a:t></a:r><a:br/><a:r><a:rPr b="0" i="1"/><a:t>Second line</a:t></a:r></a:p><a:p>${props}<a:r><a:t>\t\t</a:t></a:r></a:p><a:p>${props}<a:r><a:t>Final line</a:t></a:r></a:p>`;
                  const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="inheritance"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="2476500" cy="2667000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" horzOverflow="${wrap === 'square' ? 'clip' : 'overflow'}" vertOverflow="${wrap === 'square' ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle>${origin === 'list' ? `<a:lvl1pPr>${percentage}</a:lvl1pPr>` : ''}</a:lstStyle>${paragraphs}</p:txBody></p:sp>`;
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
                  handles.push(handle);
                }
                const measure = () =>
                  handles.map((handle) => {
                    const bounds = handle.element.getBoundingClientRect();
                    const spans = [...handle.element.querySelectorAll('span')].filter(
                      (s) => s.textContent?.trim() && !s.children.length,
                    );
                    const first = spans[0],
                      paragraph = first.parentElement!;
                    return {
                      family: getComputedStyle(paragraph).fontFamily,
                      lineHeight: getComputedStyle(paragraph).lineHeight,
                      boxes: spans.map((s) => {
                        const r = s.getBoundingClientRect();
                        return {
                          text: s.textContent,
                          x: r.x - bounds.x,
                          y: r.y - bounds.y,
                          width: r.width,
                          height: r.height,
                        };
                      }),
                    };
                  });
                await document.fonts.ready;
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const normal = measure();
                document.body.style.fontFamily = 'Tall UI Fixture';
                await document.fonts.ready;
                await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                const tall = measure();
                const probes = document.querySelectorAll(
                  'span[aria-hidden="true"][style*="-100000px"]',
                ).length;
                for (const h of handles) {
                  h.dispose();
                  h.element.remove();
                }
                return { normal, tall, probes };
              },
              { built, grouped, fit, wrap, spacing },
            );
            const sameLayout = (
              a: (typeof result.normal)[number],
              b: (typeof result.normal)[number],
            ) => {
              expect(a.family).toBe(b.family);
              expect(a.lineHeight).toBe(b.lineHeight);
              expect(a.boxes).toHaveLength(b.boxes.length);
              for (const [i, box] of a.boxes.entries()) {
                expect(box.text).toBe(b.boxes[i].text);
                // DOMRect screen coordinates accumulate float32 error at
                // different page offsets under an identical autofit transform.
                for (const key of ['x', 'y', 'width', 'height'] as const)
                  expect(box[key]).toBeCloseTo(b.boxes[i][key], 3);
              }
            };
            sameLayout(result.normal[1], result.normal[0]);
            sameLayout(result.normal[2], result.normal[0]);
            sameLayout(result.tall[1], result.tall[0]);
            sameLayout(result.tall[2], result.tall[0]);
            if (spacing === '119000') {
              expect(result.normal[1].family).toContain('Arial');
              expect(parseFloat(result.normal[1].lineHeight)).toBeCloseTo(38.08, 1);
              // Tab-only blank paragraphs keep their separate existing contract.
              sameLayout(
                { ...result.tall[1], boxes: result.tall[1].boxes.slice(0, 3) },
                { ...result.normal[1], boxes: result.normal[1].boxes.slice(0, 3) },
              );
            }
            expect(result.probes).toBe(0);
          });
        }

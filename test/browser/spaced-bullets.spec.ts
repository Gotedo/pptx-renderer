import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const fit of ['spAutoFit', 'noAutofit', 'normAutofit'])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        test(`spacious bullet baseline: group=${grouped}, fit=${fit}, wrap=${wrap}, clip=${clip}`, async ({
          page,
        }) => {
          await page.goto('/test/browser/blank.html');
          const result = await page.evaluate(
            async ({ grouped, fit, wrap, clip }) => {
              const { parseXml } = await import('/src/parser/XmlParser.ts');
              const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
              const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
              const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
              const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
              const ns =
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
              const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Spaced list"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="952500"/><a:ext cx="3810000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/><a:p><a:pPr marL="342900" indent="-342900"><a:lnSpc><a:spcPct val="200000"/></a:lnSpc><a:buFont typeface="Trebuchet MS"/><a:buChar char="•"/><a:defRPr sz="2000" b="1"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr sz="2000" b="1"><a:latin typeface="Arial"/></a:rPr><a:t>Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu</a:t></a:r></a:p></p:txBody></p:sp>`;
              const p = presentation();
              p.width = 1000;
              p.height = 700;
              p.slides[0].nodes = grouped
                ? [
                    parseGroupNode(
                      parseXml(
                        `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="9525000" cy="6667500"/><a:chOff x="0" y="0"/><a:chExt cx="9525000" cy="6667500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                      ),
                    ),
                  ]
                : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
              document.body.style.fontFamily = 'monospace';
              const h = renderSlide(p, p.slides[0]);
              document.body.append(h.element);
              await h.ready;
              const glyph = [...h.element.querySelectorAll('span')].find((e) =>
                e.textContent?.startsWith('Alpha'),
              )!;
              const paragraph = glyph.parentElement!,
                marker = paragraph.firstElementChild as HTMLElement;
              const baseline = (element: HTMLElement) => {
                const probe = document.createElement('span');
                probe.style.cssText =
                  'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
                element.prepend(probe);
                const result =
                  probe.getBoundingClientRect().top - paragraph.getBoundingClientRect().top;
                probe.remove();
                return result;
              };
              const result = {
                glyph: baseline(glyph),
                marker: baseline(marker),
                line: parseFloat(getComputedStyle(paragraph).lineHeight),
                position: marker.style.position,
                scroll: paragraph.scrollWidth,
                client: paragraph.clientWidth,
              };
              h.dispose();
              h.element.remove();
              return result;
            },
            { grouped, fit, wrap, clip },
          );
          if (fit !== 'normAutofit' && wrap === 'square') {
            expect(result.glyph).toBeCloseTo(48, 1);
            expect(result.marker).toBeCloseTo(48, 1);
            expect(result.line).toBeCloseTo(64, 1);
            expect(result.position).toBe('absolute');
            expect(result.scroll).toBeLessThanOrEqual(result.client + 1);
          } else expect(Math.abs(result.glyph - 48)).toBeGreaterThan(1);
        });

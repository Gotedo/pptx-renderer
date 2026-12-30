import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    for (const content of ['wrapped', 'soft', 'single'])
      for (const clip of [false, true])
        test(`single paragraph cell: group=${grouped}, fit=${fit}, content=${content}, clip=${clip}`, async ({
          page,
        }) => {
          await page.goto('/test/browser/blank.html');
          const result = await page.evaluate(
            async ({ grouped, fit, content, clip }) => {
              const { parseXml } = await import('/src/parser/XmlParser.ts');
              const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
              const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
              const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
              const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
              const ns =
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
              const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Single paragraph"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="${content === 'wrapped' ? (grouped ? 857250 : 1714500) : 5715000}" cy="3810000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${content === 'wrapped' ? 'square' : 'none'}" lIns="95250" rIns="95250" tIns="47625" bIns="47625" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}"><a:${fit}/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/><a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr b="1"/><a:t>AgQp </a:t></a:r>${content === 'soft' ? '<a:br/>' : ''}<a:r><a:rPr b="0"/><a:t>line AgQp line</a:t></a:r></a:p></p:txBody></p:sp>`;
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
              document.body.style.height = '2500px';
              const input = document.createElement('input');
              document.body.append(input);
              input.focus();
              window.scrollTo(0, 160);
              const before = { focus: document.activeElement === input, scroll: window.scrollY };
              const h = renderSlide(p, p.slides[0]);
              // Ready must also work while the consumer has not attached the slide.
              await h.ready;
              const after = {
                focus: document.activeElement === input,
                scroll: window.scrollY,
                connected: h.element.isConnected,
              };
              document.body.append(h.element);
              const run = [...h.element.querySelectorAll('span')].find(
                (s) => s.textContent === 'AgQp ',
              )!;
              const paragraph = run.parentElement!;
              const regular = [...paragraph.querySelectorAll('span')].find(
                (s) => s.textContent === 'line AgQp line',
              )!;
              const range = document.createRange();
              range.selectNodeContents(regular);
              const scale =
                paragraph.getBoundingClientRect().width /
                parseFloat(getComputedStyle(paragraph).width);
              const tops = [
                ...new Set(
                  [...range.getClientRects()]
                    .filter((r) => r.width > 0)
                    .map((r) => Math.round((r.top / scale) * 100) / 100),
                ),
              ];
              const probe = document.createElement('span');
              probe.style.cssText =
                'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
              run.prepend(probe);
              const baseline =
                (probe.getBoundingClientRect().top - paragraph.getBoundingClientRect().top) / scale;
              probe.remove();
              const answer = {
                before,
                after,
                line: parseFloat(getComputedStyle(paragraph).lineHeight),
                top: run.style.top,
                baseline,
                tops,
                regularWeight: getComputedStyle(regular).fontWeight,
                probes: document.querySelectorAll('[aria-hidden="true"][style*="-100000px"]')
                  .length,
              };
              h.dispose();
              h.element.remove();
              input.remove();
              return answer;
            },
            { grouped, fit, content, clip },
          );
          expect(result.after).toEqual({ ...result.before, connected: false });
          expect(result.probes).toBe(0);
          if (content === 'single') {
            expect(result.top).toBe('');
            expect(result.tops).toHaveLength(1);
          } else {
            expect(result.line).toBeCloseTo(32, 1);
            expect(result.baseline).toBeCloseTo(25.6, 1);
            expect(result.top).not.toBe('');
            expect(result.regularWeight).toBe('400');
            if (content === 'wrapped') expect(result.tops.length).toBeGreaterThan(1);
          }
        });

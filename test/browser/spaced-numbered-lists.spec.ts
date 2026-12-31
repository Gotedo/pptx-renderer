import { expect, test } from '@playwright/test';

for (const built of [false, true])
  for (const grouped of [false, true]) {
    test(`percentage numbered lists preserve marker baselines: built=${built}, group=${grouped}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      const rows = await page.evaluate(
        async ({ built, grouped }) => {
          const { renderSlide } = await import(
            built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
          );
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
          const rows = [];
          document.body.style.fontFamily = 'monospace';
          document.body.style.lineHeight = '99px';
          for (const fit of ['spAutoFit', 'noAutofit', 'normAutofit'])
            for (const bold of [false, true])
              for (const wrap of ['square', 'none'])
                for (const clip of [false, true])
                  for (const zoom of [1, 1.5]) {
                    const p = presentation();
                    p.width = 1200;
                    p.height = 800;
                    p.slides[0].rels.set('link', {
                      type: 'hyperlink',
                      target: 'https://example.test/music',
                      targetMode: 'External',
                    });
                    const paragraphs = Array.from(
                      { length: 2 },
                      (_, i) =>
                        `<a:p><a:pPr marL="342900" indent="-342900"><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="300"/></a:spcBef><a:spcAft><a:spcPts val="600"/></a:spcAft><a:buFont typeface="+mj-lt"/><a:buAutoNum type="alphaUcPeriod"/><a:defRPr sz="2000" b="${bold ? 1 : 0}"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr sz="2000" b="${bold ? 1 : 0}"><a:latin typeface="Arial"/>${i ? '<a:hlinkClick r:id="link"/>' : ''}</a:rPr><a:t>Alpha beta gamma delta epsilon zeta</a:t></a:r></a:p>`,
                    ).join('');
                    const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Numbered percentages"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
                    p.slides[0].nodes = grouped
                      ? [
                          parseGroupNode(
                            parseXml(
                              `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="3810000" cy="2857500"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                            ),
                          ),
                        ]
                      : [
                          parseShapeNode(
                            parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'),
                          ),
                        ];
                    const handle = renderSlide(p, p.slides[0]);
                    handle.element.style.transform = `scale(${zoom})`;
                    handle.element.style.transformOrigin = '0 0';
                    document.body.append(handle.element);
                    try {
                      await handle.ready;
                      const scale = zoom;
                      const glyphs = [...handle.element.querySelectorAll('span,a')].filter((e) =>
                        e.textContent?.startsWith('Alpha'),
                      );
                      const baselines = glyphs.map((glyph) => {
                        const paragraph = glyph.parentElement!,
                          marker = paragraph.firstElementChild as HTMLElement;
                        const baseline = (element: HTMLElement) => {
                          const probe = document.createElement('span');
                          probe.style.cssText =
                            'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
                          element.prepend(probe);
                          const y =
                            (probe.getBoundingClientRect().top -
                              paragraph.getBoundingClientRect().top) /
                            scale;
                          probe.remove();
                          return y;
                        };
                        return {
                          glyph: baseline(glyph),
                          marker: baseline(marker),
                          weight: getComputedStyle(marker).fontWeight,
                          text: marker.textContent?.trim(),
                          line: parseFloat(getComputedStyle(paragraph).lineHeight),
                          lines:
                            paragraph.getBoundingClientRect().height /
                            (scale * parseFloat(getComputedStyle(paragraph).lineHeight)),
                        };
                      });
                      rows.push({ fit, bold, wrap, clip, zoom, baselines });
                    } finally {
                      handle.dispose();
                      handle.element.remove();
                    }
                  }
          return rows;
        },
        { built, grouped },
      );
      expect(rows).toHaveLength(48);
      for (const row of rows) {
        expect(row.baselines).toHaveLength(2);
        row.baselines.forEach((value, i) => {
          expect(value.weight).toBe(row.bold ? '700' : '400');
          expect(value.text).toBe(i ? 'B.' : 'A.');
          if (row.fit !== 'normAutofit' && row.wrap === 'square') {
            expect(value.glyph).toBeCloseTo(36, 1);
            expect(value.marker).toBeCloseTo(36, 1);
            expect(value.line).toBeCloseTo(48, 1);
            expect(value.lines).toBeGreaterThan(1);
          } else expect(Math.abs(value.glyph - 36)).toBeGreaterThan(0.1);
        });
      }
    });
  }

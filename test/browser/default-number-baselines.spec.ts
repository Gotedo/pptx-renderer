import { expect, test } from '@playwright/test';

for (const built of [false, true]) {
  test(`default number baselines preserve layout and explicit opt-outs: built=${built}`, async ({
    page,
  }) => {
    await page.goto('/test/browser/blank.html');
    const rows = await page.evaluate(
      async ({ built }) => {
        const { renderSlide } = await import(
          built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
        );
        const { parseXml } = await import('/src/parser/XmlParser.ts');
        const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
        const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
        const { parseTableNode } = await import('/src/model/nodes/TableNode.ts');
        const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
        const { coverageFont, coverageCmap, coverageFormat12 } =
          await import('/test/fixtures/fontCoverageFont.ts');
        const ns =
          'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
        const rows = [];
        for (const variant of [
          'native',
          'noAutofit',
          'detached',
          'vertical',
          'rotated',
          'table',
          'nowrap',
          'adjacent',
          'link',
          'wrapped',
          'explicit-percent',
          'point-spacing',
          'group',
          'mixed-size',
          'mixed-weight',
          'metrics',
          'normAutofit',
          'center',
          'centered-text',
          'inline-marker',
          'font-align',
          'outline',
          'no-font',
          'failed-font',
          'unsupported-synthesis',
          'unknown-glyph',
          'real-bold',
          'italic',
        ])
          for (const bold of [false, true])
            for (const zoom of [1, 1.5]) {
              const font = coverageFont(
                coverageCmap([
                  {
                    platform: 3,
                    encoding: 10,
                    data: coverageFormat12(
                      Array.from({ length: 96 }, (_, i) => [i + 32, i + 32, i ? 1 : 3]),
                    ),
                  },
                ]),
              );
              const p = presentation();
              p.width = 600;
              p.height = 400;
              const width = variant === 'wrapped' ? 100 : 520;
              const run = (text: string, size = 1800, weight = bold) =>
                `<a:r><a:rPr sz="${size}" b="${weight ? 1 : 0}" i="${variant === 'italic' ? 1 : 0}"><a:latin typeface="Number Fixture"/>${variant === 'link' ? '<a:hlinkClick action="ppaction://hlinkshowjump?jump=nextslide"/>' : ''}${variant === 'outline' ? '<a:ln w="9525"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln>' : ''}</a:rPr><a:t>${text}</a:t></a:r>`;
              const paragraphs = Array.from(
                { length: 3 },
                (_, i) =>
                  `<a:p><a:pPr algn="${variant === 'centered-text' ? 'ctr' : 'l'}" marL="${variant === 'inline-marker' ? 0 : 228600}" indent="${variant === 'inline-marker' ? 0 : -228600}" fontAlgn="${variant === 'font-align' ? 'ctr' : 'auto'}"><a:spcBef><a:spcPts val="300"/></a:spcBef><a:spcAft><a:spcPts val="600"/></a:spcAft>${variant === 'explicit-percent' ? '<a:lnSpc><a:spcPct val="110000"/></a:lnSpc>' : ''}${variant === 'point-spacing' ? '<a:lnSpc><a:spcPts val="2400"/></a:lnSpc>' : ''}<a:buAutoNum type="arabicParenR"/><a:defRPr sz="1800" b="${bold ? 1 : 0}" i="${variant === 'italic' ? 1 : 0}"><a:latin typeface="Number Fixture"/></a:defRPr></a:pPr>${variant === 'native' ? run('AV AV') : run(variant === 'unknown-glyph' ? 'AV Ω' : 'AV ') + run('AV', variant === 'mixed-size' ? 1400 : 1800, variant === 'mixed-weight' && i === 1 ? !bold : bold)}</a:p>`,
              ).join('');
              const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="numbers"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${variant === 'rotated' ? ' rot="600000"' : ''}><a:off x="286988" y="239744"/><a:ext cx="${width * 9525}" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr${variant === 'vertical' ? ' vert="vert"' : ''} wrap="${variant === 'nowrap' ? 'none' : 'square'}" anchor="${variant === 'center' ? 'ctr' : 't'}" lIns="91440" rIns="91440" tIns="45720" bIns="45720"><a:${variant === 'normAutofit' ? 'normAutofit' : variant === 'noAutofit' ? 'noAutofit' : 'spAutoFit'}/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
              p.slides[0].nodes = [
                variant === 'table'
                  ? parseTableNode(
                      parseXml(
                        `<p:graphicFrame ${ns}><p:xfrm><a:off x="286988" y="239744"/><a:ext cx="4953000" cy="2857500"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="4953000"/></a:tblGrid><a:tr h="2857500"><a:tc><a:txBody><a:bodyPr><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</a:txBody><a:tcPr anchor="t"/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
                      ),
                    )
                  : variant === 'group'
                    ? parseGroupNode(
                        parseXml(
                          `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="3810000"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="3810000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                        ),
                      )
                    : parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp')),
              ];
              const supports = CSS.supports;
              if (variant === 'unsupported-synthesis') CSS.supports = () => false;
              const h = renderSlide(p, p.slides[0], {
                fontFaces:
                  variant === 'no-font'
                    ? []
                    : [
                        {
                          family: 'Number Fixture',
                          source: variant === 'failed-font' ? new Uint8Array([1, 2, 3]) : font,
                          descriptors:
                            variant === 'metrics'
                              ? {
                                  ascentOverride: '80%',
                                  descentOverride: '20%',
                                  lineGapOverride: '0%',
                                }
                              : variant === 'real-bold'
                                ? { weight: '700' }
                                : undefined,
                        },
                      ],
              });
              h.element.style.transform = `scale(${zoom})`;
              h.element.style.transformOrigin = '0 0';
              if (variant !== 'detached') document.body.append(h.element);
              await h.ready;
              CSS.supports = supports;
              if (variant === 'detached') document.body.append(h.element);
              const root = h.element.getBoundingClientRect();
              const spans = [...h.element.querySelectorAll('span')].filter((s) =>
                s.textContent?.startsWith(variant === 'unknown-glyph' ? 'AV Ω' : 'AV '),
              );
              const layout = spans.map((s) => {
                const para = s.parentElement!,
                  css = getComputedStyle(s),
                  marker = document.createElement('span');
                marker.style.cssText =
                  'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
                s.append(marker);
                const baseline = (marker.getBoundingClientRect().top - root.top) / zoom;
                marker.remove();
                s.normalize();
                return {
                  baseline,
                  width:
                    (para.lastElementChild!.getBoundingClientRect().right -
                      s.getBoundingClientRect().left) /
                    zoom,
                  paragraphTop: (para.getBoundingClientRect().top - root.top) / zoom,
                  paragraphHeight: para.getBoundingClientRect().height / zoom,
                  stroke: parseFloat(css.webkitTextStrokeWidth),
                  synthesis: css.getPropertyValue('font-synthesis-weight'),
                  markerStroke: parseFloat(
                    getComputedStyle(para.firstElementChild!).webkitTextStrokeWidth,
                  ),
                };
              });
              rows.push({
                variant,
                bold,
                zoom,
                layout,
                scrollWidth: h.element.scrollWidth,
                clientWidth: h.element.clientWidth,
              });
              h.dispose();
              h.element.remove();
            }
        return rows;
      },
      { built },
    );
    for (const row of rows) {
      expect(row.layout, JSON.stringify(row)).toHaveLength(3);
      const positive = [
        'native',
        'noAutofit',
        'detached',
        'nowrap',
        'adjacent',
        'link',
        'real-bold',
      ].includes(row.variant);
      for (const [i, line] of row.layout.entries()) {
        if (positive) {
          expect(
            Math.abs(line.baseline - row.layout[0].paragraphTop - [23, 64, 105][i]),
            JSON.stringify(row),
          ).toBeLessThan(0.025);
          expect(line.paragraphHeight, JSON.stringify(row)).toBeCloseTo(28.8, 1);
          expect(line.width, JSON.stringify(row)).toBeCloseTo(71.6667, 1);
        }
        const nativeBold = positive && row.bold && row.variant !== 'real-bold';
        expect(line.stroke, JSON.stringify(row)).toBeCloseTo(
          row.variant === 'outline' ? 1 : nativeBold ? 0.64 : 0,
          3,
        );
        if (nativeBold) expect(line.synthesis).toBe('none');
        expect(line.markerStroke, JSON.stringify(row)).toBeCloseTo(nativeBold ? 0.64 : 0, 3);
      }
      if (positive) expect(row.scrollWidth, JSON.stringify(row)).toBe(row.clientWidth);
    }
  });
}

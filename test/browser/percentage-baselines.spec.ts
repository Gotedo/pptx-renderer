import { expect, test } from '@playwright/test';

for (const built of [false, true]) {
  test(`percentage baseline grid preserves paragraph flow and opt-outs: built=${built}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto('/test/browser/blank.html');
    const results = await page.evaluate(
      async ({ built }) => {
        const { renderSlide } = await import(
          built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
        );
        const { parseXml } = await import('/src/parser/XmlParser.ts');
        const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
        const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
        const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
        const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
        const ns =
          'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
        const results = [];
        for (const variant of [
          'plain',
          'adjacent',
          'tabs',
          'link',
          'detached',
          'real-bold',
          'italic',
          'tail',
          'space',
          'point',
          'unknown',
          'highlight',
          'baseline',
          'synthetic-bold',
          'no-font',
          'failed-font',
          'metrics',
          'low-ascent',
          'wrapped',
          'break',
          'mixed-size',
          'center',
          'rotated',
          'group',
          'vertical',
        ]) {
          for (const zoom of [1, 1.5]) {
            const p = presentation();
            p.width = 600;
            p.height = 500;
            const sizes = [18, 10.5, 30, 18];
            const run = (text: string, size: number) =>
              `<a:r><a:rPr sz="${size * 100}" b="${['real-bold', 'synthetic-bold'].includes(variant) ? 1 : 0}" i="${variant === 'italic' ? 1 : 0}"${variant === 'baseline' ? ' baseline="10000"' : ''}><a:latin typeface="Grid Fixture"/>${variant === 'link' ? '<a:hlinkClick action="ppaction://hlinkshowjump?jump=nextslide"/>' : ''}${variant === 'highlight' ? '<a:highlight><a:srgbClr val="FFFF00"/></a:highlight>' : ''}</a:rPr><a:t>${text}</a:t></a:r>`;
            const paragraphs = sizes
              .map(
                (size, i) =>
                  `<a:p><a:pPr><a:lnSpc><a:${variant === 'point' ? 'spcPts val="2400"' : 'spcPct val="110000"'}/></a:lnSpc><a:spcBef><a:spcPts val="${variant === 'space' ? 625 : 0}"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/><a:defRPr sz="${size * 100}"><a:latin typeface="Grid Fixture"/></a:defRPr></a:pPr>${i === 1 ? `<a:endParaRPr sz="1050"><a:latin typeface="Grid Fixture"/></a:endParaRPr>` : run(variant === 'unknown' || (variant === 'tail' && i === 3) ? 'AV Ω' : variant === 'tabs' ? 'AV\tAV' : variant === 'wrapped' ? 'AV AV AV AV AV AV AV' : 'AV ', size) + (variant === 'break' ? '<a:br/>' : '') + run('AV', variant === 'mixed-size' ? size - 3 : size)}</a:p>`,
              )
              .join('');
            const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Grid"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${variant === 'rotated' ? ' rot="600000"' : ''}><a:off x="286988" y="239744"/><a:ext cx="${(variant === 'wrapped' ? 100 : 520) * 9525}" cy="3810000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr spcFirstLastPara="1" wrap="square"${variant === 'vertical' ? ' vert="vert"' : ''} anchor="${variant === 'center' ? 'ctr' : 't'}" lIns="91440" rIns="91440" tIns="45720" bIns="45720"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
            p.slides[0].nodes =
              variant === 'group'
                ? [
                    parseGroupNode(
                      parseXml(
                        `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="4762500"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="4762500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                      ),
                    ),
                  ]
                : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
            const font = coverageFont();
            if (variant === 'low-ascent') {
              const view = new DataView(font.buffer);
              for (let i = 0; i < view.getUint16(4); i++) {
                const at = 12 + i * 16;
                if (String.fromCharCode(...font.slice(at, at + 4)) === 'OS/2') {
                  const offset = view.getUint32(at + 8);
                  view.setUint16(offset + 74, 700);
                  view.setUint16(offset + 76, 300);
                }
              }
            }
            const faces =
              variant === 'no-font'
                ? []
                : [
                    {
                      family: 'Grid Fixture',
                      source: variant === 'failed-font' ? new Uint8Array([1, 2, 3]) : font,
                      descriptors:
                        variant === 'real-bold'
                          ? { weight: '700' }
                          : variant === 'italic'
                            ? { style: 'italic' }
                            : variant === 'metrics'
                              ? {
                                  ascentOverride: '80%',
                                  descentOverride: '20%',
                                  lineGapOverride: '0%',
                                }
                              : undefined,
                    },
                  ];
            const h = renderSlide(p, p.slides[0], { fontFaces: faces });
            h.element.style.transform = `scale(${zoom})`;
            h.element.style.transformOrigin = '0 0';
            if (variant !== 'detached') document.body.append(h.element);
            await h.ready;
            if (variant === 'detached') document.body.append(h.element);
            const root = h.element.getBoundingClientRect();
            const spans = [...h.element.querySelectorAll('span')].filter(
              (s) => s.firstChild?.nodeType === Node.TEXT_NODE && s.textContent?.startsWith('AV'),
            );
            const layout = spans.map((s) => {
              const para = s.parentElement!;
              const probe = document.createElement('span');
              probe.style.cssText =
                'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
              s.append(probe);
              const baseline = (probe.getBoundingClientRect().top - root.top) / zoom;
              probe.remove();
              s.normalize();
              const rect = para.getBoundingClientRect();
              return {
                paragraphIndex: [...para.parentElement!.children].indexOf(para),
                text: s.textContent,
                baseline,
                paragraphTop: (rect.top - root.top) / zoom,
                height: rect.height / zoom,
                width: s.getBoundingClientRect().width / zoom,
              };
            });
            results.push({
              variant,
              zoom,
              layout,
              scrollWidth: h.element.scrollWidth,
              clientWidth: h.element.clientWidth,
              probes: h.element.querySelectorAll('span:empty').length,
            });
            h.dispose();
            h.element.remove();
          }
        }
        return results;
      },
      { built },
    );
    for (const result of results) {
      const positive = [
        'plain',
        'adjacent',
        'tabs',
        'link',
        'detached',
        'real-bold',
        'italic',
        'tail',
      ].includes(result.variant);
      const firstByParagraph = result.layout.filter(
        (r, i, a) => !i || r.paragraphIndex !== a[i - 1].paragraphIndex,
      );
      expect(firstByParagraph.length, JSON.stringify(result)).toBeGreaterThanOrEqual(3);
      if (positive) {
        const checked = result.variant === 'tail' ? firstByParagraph.slice(0, 2) : firstByParagraph;
        for (const [i, row] of checked.entries()) {
          expect(
            Math.abs(row.baseline - firstByParagraph[0].paragraphTop - [24, 90, 127][i]),
            JSON.stringify(result),
          ).toBeLessThan(0.025);
          expect(row.height, JSON.stringify(result)).toBeCloseTo([31.68, 52.8, 31.68][i], 1);
        }
        expect(result.scrollWidth, JSON.stringify(result)).toBe(result.clientWidth);
        if (result.variant === 'tail') {
          expect(
            Math.abs(firstByParagraph[2].baseline - firstByParagraph[0].paragraphTop - 127),
            JSON.stringify(result),
          ).toBeGreaterThan(0.05);
        }
      } else if (result.variant === 'point') {
        expect(firstByParagraph[0].height, JSON.stringify(result)).toBe(33);
      } else if (
        !['rotated', 'vertical', 'wrapped', 'mixed-size', 'baseline'].includes(result.variant)
      ) {
        expect(
          Math.abs(firstByParagraph[0].baseline - firstByParagraph[0].paragraphTop - 24),
          JSON.stringify(result),
        ).toBeGreaterThan(0.05);
      }
    }
  });
}

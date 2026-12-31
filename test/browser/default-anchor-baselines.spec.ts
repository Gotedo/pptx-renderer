import { expect, test } from '@playwright/test';

for (const built of [false, true]) {
  test(`default single-line anchors preserve glyphs and opt-outs: built=${built}`, async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto('/test/browser/blank.html');
    const rows = await page.evaluate(
      async ({ built, buildNonce }) => {
        const { renderSlide } = await import(
          built
            ? `/dist/aiden0z-pptx-renderer.browser.es.js?anchorBuild=${buildNonce}`
            : '/src/renderer/SlideRenderer.ts'
        );
        const { parseXml } = await import('/src/parser/XmlParser.ts');
        const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
        const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
        const { parseTableNode } = await import('/src/model/nodes/TableNode.ts');
        const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
        const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
        const font = coverageFont(),
          view = new DataView(font.buffer);
        for (let i = 0; i < view.getUint16(4); i++) {
          const at = 12 + i * 16;
          if (String.fromCharCode(...font.slice(at, at + 4)) === 'OS/2') {
            const offset = view.getUint32(at + 8);
            view.setUint16(offset + 74, 850);
            view.setUint16(offset + 76, 150);
          }
        }
        const ns =
          'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
        const rows = [];
        for (const variant of [
          'native',
          'title',
          'adjacent',
          'link',
          'detached',
          'compact',
          'clip',
          'highlight',
          'group',
          'rotated',
          'wrapped',
          'break',
          'normAutofit',
          'explicit-percent',
          'point-spacing',
          'unknown',
          'failed-font',
          'no-font',
          'mixed-size',
          'mixed-style',
          'baseline',
          'table',
          'aborted',
          'space',
          'hidden',
          'inner-scale',
          'font-align',
        ])
          for (const anchor of ['t', 'ctr', 'b'])
            for (const zoom of [1, 1.5]) {
              const width = variant === 'wrapped' ? 64 : 300,
                height = variant === 'compact' ? 24 : 200;
              const run = (text: string, last = false) =>
                `<a:r><a:rPr sz="${variant === 'mixed-size' && last ? 1800 : 2000}" b="${variant === 'mixed-style' && last ? 1 : 0}"${variant === 'baseline' ? ' baseline="10000"' : ''}><a:latin typeface="Anchor Fixture"/>${variant === 'link' ? '<a:hlinkClick r:id="link"/>' : ''}${variant === 'highlight' ? '<a:highlight><a:srgbClr val="FFFF00"/></a:highlight>' : ''}</a:rPr><a:t>${text}</a:t></a:r>`;
              const paragraph = `<a:p><a:pPr algn="l" fontAlgn="${variant === 'font-align' ? 't' : 'auto'}">${variant === 'explicit-percent' ? '<a:lnSpc><a:spcPct val="100000"/></a:lnSpc>' : variant === 'point-spacing' ? '<a:lnSpc><a:spcPts val="2400"/></a:lnSpc>' : ''}<a:spcBef><a:spcPts val="${variant === 'space' ? 600 : 0}"/></a:spcBef><a:spcAft><a:spcPts val="${variant === 'space' ? 300 : 0}"/></a:spcAft><a:buNone/><a:defRPr sz="2000" b="0"><a:latin typeface="Anchor Fixture"/></a:defRPr></a:pPr>${run(variant === 'wrapped' ? 'AV AV AV AV AV AV' : variant === 'unknown' ? 'AVÉ' : 'AV')}${variant === 'break' ? '<a:br/>' : ''}${['adjacent', 'mixed-size', 'mixed-style', 'break'].includes(variant) ? run('AV', true) : ''}</a:p>`;
              const body = `<a:bodyPr spcFirstLastPara="${variant === 'space' ? 1 : 0}" anchor="${anchor}" wrap="square" lIns="91440" rIns="91440" tIns="45720" bIns="45720">${variant === 'normAutofit' ? '<a:normAutofit fontScale="80000"/>' : '<a:noAutofit/>'}</a:bodyPr><a:lstStyle/>${paragraph}`;
              const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Anchor"/><p:cNvSpPr/><p:nvPr>${variant === 'title' ? '<p:ph type="title"/>' : ''}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm${variant === 'rotated' ? ' rot="600000"' : ''}><a:off x="286988" y="239744"/><a:ext cx="${width * 9525}" cy="${height * 9525}"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody>${body.replace('<a:bodyPr ', `<a:bodyPr horzOverflow="${variant === 'clip' ? 'clip' : 'overflow'}" vertOverflow="${variant === 'clip' ? 'clip' : 'overflow'}" `)}</p:txBody></p:sp>`;
              const samples = [];
              for (const bytes of [true, false]) {
                const p = presentation();
                p.width = 600;
                p.height = 500;
                p.slides[0].rels.set('link', {
                  type: 'hyperlink',
                  target: 'https://example.test/',
                  targetMode: 'External',
                });
                p.slides[0].nodes =
                  variant === 'group'
                    ? [
                        parseGroupNode(
                          parseXml(
                            `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="4762500"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="4762500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                          ),
                        ),
                      ]
                    : variant === 'table'
                      ? [
                          parseTableNode(
                            parseXml(
                              `<p:graphicFrame ${ns}><p:xfrm><a:off x="286988" y="239744"/><a:ext cx="${width * 9525}" cy="${height * 9525}"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${width * 9525}"/></a:tblGrid><a:tr h="${height * 9525}"><a:tc><a:txBody>${body}</a:txBody><a:tcPr anchor="${anchor}"/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
                            ),
                          ),
                        ]
                      : [
                          parseShapeNode(
                            parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'),
                          ),
                        ];
                const data = variant === 'failed-font' ? new Uint8Array([1, 2, 3]) : font;
                // The URL loads the identical glyph program without byte-font metadata.
                // All fixture advances at 20pt are integral, so glyph flow is unchanged.
                const source = bytes
                  ? data
                  : `url(data:font/ttf;base64,${btoa(String.fromCharCode(...data))})`;
                const h = renderSlide(p, p.slides[0], {
                  fontFaces: variant === 'no-font' ? [] : [{ family: 'Anchor Fixture', source }],
                });
                h.element.style.transform = `scale(${zoom})`;
                h.element.style.transformOrigin = '0 0';
                if (variant === 'hidden') h.element.style.display = 'none';
                if (variant === 'inner-scale')
                  (h.element.firstElementChild as HTMLElement).style.transform = 'scale(1.5)';
                if (variant !== 'detached') document.body.append(h.element);
                if (variant === 'aborted') h.dispose();
                await h.ready;
                if (variant === 'hidden') h.element.style.display = '';
                if (variant === 'detached') document.body.append(h.element);
                const root = h.element.getBoundingClientRect();
                const glyph = [...h.element.querySelectorAll('span,a')].find(
                  (s) =>
                    s.firstChild?.nodeType === Node.TEXT_NODE && s.textContent?.startsWith('AV'),
                )!;
                const para = glyph.parentElement!,
                  frame = para.parentElement!,
                  box = frame.getBoundingClientRect(),
                  css = getComputedStyle(frame),
                  pt = parseFloat(css.paddingTop) || 0,
                  pb = parseFloat(css.paddingBottom) || 0;
                const marker = document.createElement('span');
                marker.style.cssText =
                  'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline;margin:0;padding:0;border:0';
                glyph.prepend(marker);
                const baseline = (marker.getBoundingClientRect().top - root.top) / zoom;
                marker.remove();
                glyph.normalize();
                samples.push({
                  baseline,
                  origin: (box.top - root.top) / zoom + pt,
                  available: box.height / zoom - pt - pb,
                  paragraphHeight: para.getBoundingClientRect().height / zoom,
                  width: glyph.getBoundingClientRect().width / zoom,
                  text: para.textContent,
                  scroll: h.element.scrollWidth,
                  client: h.element.clientWidth,
                });
                h.dispose();
                h.element.remove();
              }
              rows.push({ variant, anchor, zoom, samples });
            }
        return rows;
      },
      { built, buildNonce: Date.now() },
    );
    for (const row of rows) {
      const [actual, reference] = row.samples;
      const positive = [
        'native',
        'title',
        'adjacent',
        'link',
        'detached',
        'compact',
        'clip',
        'highlight',
      ].includes(row.variant);
      expect(actual.text, JSON.stringify(row)).toBe(reference.text);
      if (positive) {
        const extra =
          row.anchor === 't' ? 0 : (actual.available - 32) / (row.anchor === 'ctr' ? 2 : 1);
        expect(
          Math.abs(actual.baseline - actual.origin - extra - 27),
          JSON.stringify(row),
        ).toBeLessThan(0.025);
        expect(actual.width, JSON.stringify(row)).toBeCloseTo(reference.width, 1);
        expect(actual.scroll, JSON.stringify(row)).toBe(actual.client);
      } else {
        expect(actual.baseline, JSON.stringify(row)).toBeCloseTo(reference.baseline, 1);
        expect(actual.paragraphHeight, JSON.stringify(row)).toBeCloseTo(
          reference.paragraphHeight,
          1,
        );
      }
    }
  });
}

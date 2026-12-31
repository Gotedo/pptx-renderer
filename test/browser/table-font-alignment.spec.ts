import { expect, test } from '@playwright/test';

for (const built of [false, true]) {
  test(`table font alignment uses native baselines and preserves opt-outs: built=${built}`, async ({
    page,
  }) => {
    await page.goto('/test/browser/blank.html');
    const rows = await page.evaluate(
      async ({ built }) => {
        const { renderSlide } = await import(
          built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
        );
        const { parseXml } = await import('/src/parser/XmlParser.ts');
        const { parseTableNode } = await import('/src/model/nodes/TableNode.ts');
        const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
        const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
        const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
        const ns =
          'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
        const rows = [];
        for (const variant of [
          'native',
          'wrapped',
          'point-spacing',
          'mixed-size',
          'metrics',
          'group',
          'rotated',
        ])
          for (const zoom of [1, 1.5]) {
            const variants = [];
            for (const mode of ['auto', 'base', 't', 'ctr', 'b']) {
              const p = presentation();
              p.width = 600;
              p.height = 400;
              const width = variant === 'wrapped' ? 50 : 300;
              const run = (text: string, size = 2200) =>
                `<a:r><a:rPr sz="${size}" b="0" i="0"><a:latin typeface="Table Fixture"/></a:rPr><a:t>${text}</a:t></a:r>`;
              const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="1" name="table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm${variant === 'rotated' ? ' rot="600000"' : ''}><a:off x="286988" y="239744"/><a:ext cx="${width * 9525}" cy="1143000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${width * 9525}"/></a:tblGrid><a:tr h="1143000"><a:tc><a:txBody><a:bodyPr wrap="square"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr fontAlgn="${mode}">${variant === 'point-spacing' ? '<a:lnSpc><a:spcPts val="2200"/></a:lnSpc>' : ''}<a:buNone/><a:defRPr sz="2200" b="0" i="0"><a:latin typeface="Table Fixture"/></a:defRPr></a:pPr>${run(variant === 'wrapped' ? 'AV AV AV' : 'AV ')}${run('AV', variant === 'mixed-size' ? 1100 : 2200)}</a:p></a:txBody><a:tcPr anchor="ctr" marL="91440" marR="91440" marT="45720" marB="68580"/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
              p.slides[0].nodes = [
                variant === 'group'
                  ? parseGroupNode(
                      parseXml(
                        `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="3810000"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="3810000"/></a:xfrm></p:grpSpPr>${frame}</p:grpSp>`,
                      ),
                    )
                  : parseTableNode(
                      parseXml(`<p:spTree ${ns}>${frame}</p:spTree>`).child('graphicFrame'),
                    ),
              ];
              const h = renderSlide(p, p.slides[0], {
                fontFaces: [
                  {
                    family: 'Table Fixture',
                    source: coverageFont(),
                    descriptors:
                      variant === 'metrics'
                        ? { ascentOverride: '80%', descentOverride: '20%', lineGapOverride: '0%' }
                        : undefined,
                  },
                ],
              });
              h.element.style.transform = `scale(${zoom})`;
              h.element.style.transformOrigin = '0 0';
              document.body.append(h.element);
              await h.ready;
              const span = [...h.element.querySelectorAll('span')].find((s) =>
                  s.textContent?.startsWith('AV'),
                )!,
                root = h.element.getBoundingClientRect();
              const marker = document.createElement('span');
              marker.style.cssText =
                'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
              span.append(marker);
              const baseline = (marker.getBoundingClientRect().top - root.top) / zoom;
              marker.remove();
              const range = document.createRange();
              range.selectNodeContents(span);
              variants.push({
                mode,
                baseline,
                cellTop:
                  (h.element.querySelector('td')!.getBoundingClientRect().top - root.top) / zoom,
                paintTop: span.style.top,
                rowHeight: h.element.querySelector('tr')!.getBoundingClientRect().height / zoom,
                width: range.getBoundingClientRect().width / zoom,
                rectCount: range.getClientRects().length,
              });
              h.dispose();
              h.element.remove();
            }
            rows.push({ variant, zoom, variants });
          }
        return rows;
      },
      { built },
    );
    // Independent native offsets for the fixture's 800/200 Win metrics at 22pt.
    // The browser quantizes the fractional cell origin to its layout grid.
    const offsets = { t: 23, ctr: 27, b: 30 };
    for (const row of rows) {
      for (const value of row.variants) {
        expect(value.rowHeight, JSON.stringify(row)).toBeCloseTo(
          row.variant === 'wrapped' || row.variant === 'rotated' ? row.variants[0].rowHeight : 120,
          1,
        );
        if (row.variant === 'native' && value.mode in offsets)
          expect(
            Math.abs(
              value.baseline - (value.cellTop + 41.2 + offsets[value.mode as keyof typeof offsets]),
            ),
            JSON.stringify(row),
          ).toBeLessThan(0.025);
        else expect(value.baseline, JSON.stringify(row)).toBeCloseTo(row.variants[0].baseline, 2);
        expect(value.width, JSON.stringify(row)).toBeCloseTo(row.variants[0].width, 2);
      }
    }
  });
}

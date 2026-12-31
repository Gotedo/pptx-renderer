import { expect, test } from '@playwright/test';

for (const built of [false, true]) {
  test(`mixed percentage bullets own their line cell: built=${built}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/test/browser/blank.html');
    const rows = await page.evaluate(
      async ({ built }) => {
        const { renderSlide } = await import(
          built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
        );
        const { parseXml } = await import('/src/parser/XmlParser.ts');
        const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
        const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
        const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
        const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
        const host = new FontFace('Tall Bullet Host', coverageFont(), {
          ascentOverride: '180%',
          descentOverride: '40%',
          lineGapOverride: '0%',
        });
        document.fonts.add(await host.load());
        document.body.style.fontFamily = 'Tall Bullet Host';
        const ns =
          'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
        const rows = [];
        try {
          for (const grouped of [false, true])
            for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
              for (const wrap of ['square', 'none'])
                for (const italic of [false, true])
                  for (const clip of [false, true]) {
                    const p = presentation();
                    p.width = 1000;
                    p.height = 700;
                    const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Mixed list"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="952500"/><a:ext cx="3810000" cy="3810000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" spcFirstLastPara="1" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/><a:p><a:pPr marL="285750" indent="-285750"><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="2000" b="1"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr sz="2000" b="${italic ? 0 : 1}" i="${italic ? 1 : 0}" u="sng"><a:latin typeface="Arial"/></a:rPr><a:t>AgQp </a:t></a:r><a:r><a:rPr sz="2000" b="0" i="0"><a:latin typeface="Arial"/></a:rPr><a:t>ordinary words continue long enough to wrap onto multiple physical lines</a:t></a:r></a:p></p:txBody></p:sp>`;
                    p.slides[0].nodes = grouped
                      ? [
                          parseGroupNode(
                            parseXml(
                              `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="9525000" cy="6667500"/><a:chOff x="0" y="0"/><a:chExt cx="9525000" cy="6667500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                            ),
                          ),
                        ]
                      : [
                          parseShapeNode(
                            parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'),
                          ),
                        ];
                    const h = renderSlide(p, p.slides[0]);
                    document.body.append(h.element);
                    await h.ready;
                    const glyph = [...h.element.querySelectorAll('span')].find(
                      (s) => s.textContent === 'AgQp ',
                    )!;
                    const paragraph = glyph.parentElement!;
                    const marker = paragraph.firstElementChild as HTMLElement;
                    const regular = [...paragraph.children].find((s) =>
                      s.textContent?.startsWith('ordinary'),
                    ) as HTMLElement;
                    const baseline = (element: HTMLElement) => {
                      const probe = document.createElement('span');
                      probe.style.cssText =
                        'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
                      element.prepend(probe);
                      const y =
                        probe.getBoundingClientRect().top - paragraph.getBoundingClientRect().top;
                      probe.remove();
                      return y;
                    };
                    rows.push({
                      grouped,
                      fit,
                      wrap,
                      italic,
                      clip,
                      baseline: baseline(glyph),
                      marker: baseline(marker),
                      line: parseFloat(getComputedStyle(paragraph).lineHeight),
                      height: paragraph.getBoundingClientRect().height,
                      weight: getComputedStyle(regular).fontWeight,
                      style: getComputedStyle(regular).fontStyle,
                      scroll: paragraph.scrollWidth,
                      client: paragraph.clientWidth,
                      position: marker.style.position,
                    });
                    h.dispose();
                    h.element.remove();
                  }
        } finally {
          document.fonts.delete(host);
          document.body.style.fontFamily = '';
        }
        return rows;
      },
      { built },
    );
    for (const row of rows) {
      if (row.fit !== 'normAutofit' && row.wrap === 'square') {
        expect(row.baseline, JSON.stringify(row)).toBeCloseTo(36, 1);
        expect(row.marker, JSON.stringify(row)).toBeCloseTo(36, 1);
        expect(row.line, JSON.stringify(row)).toBeCloseTo(48, 1);
        expect(row.height, JSON.stringify(row)).toBeGreaterThan(48);
        expect(row.weight).toBe('400');
        expect(row.style).toBe('normal');
        expect(row.scroll, JSON.stringify(row)).toBeLessThanOrEqual(row.client + 1);
        expect(row.position).toBe('absolute');
      } else expect(Math.abs(row.baseline - 36), JSON.stringify(row)).toBeGreaterThan(0.1);
    }
  });
}

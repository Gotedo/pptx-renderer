import { expect, test } from '@playwright/test';

for (const built of [false, true])
  for (const grouped of [false, true]) {
    test(`intrinsic italic preserves layout and explicit-style opt-outs: built=${built}, grouped=${grouped}`, async ({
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
          const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
          const rows = [];
          for (const indicator of ['head', 'post'])
            for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
              for (const wrap of ['square', 'none'])
                for (const italic of [false, true]) {
                  const variants = [];
                  for (const registeredStyle of ['normal', 'italic']) {
                    const bytes = coverageFont(),
                      v = new DataView(bytes.buffer);
                    for (let at = 12; at < 12 + v.getUint16(4) * 16; at += 16) {
                      const tag = String.fromCharCode(...bytes.subarray(at, at + 4)),
                        offset = v.getUint32(at + 8);
                      if (indicator === 'head' && tag === 'head') v.setUint16(offset + 44, 2);
                      if (indicator === 'post' && tag === 'post')
                        v.setInt32(offset + 4, -11.25 * 65536);
                    }
                    const p = presentation();
                    p.width = 600;
                    p.height = 500;
                    const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="italic"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1047750" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}${fit === 'normAutofit' ? ' fontScale="90000"' : ''}/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:buNone/></a:pPr><a:r><a:rPr sz="2400" b="0" i="${italic ? 1 : 0}"><a:latin typeface="Intrinsic Fixture"/></a:rPr><a:t>AV AV AV</a:t></a:r><a:r><a:rPr sz="2400" b="0" i="0"><a:latin typeface="Intrinsic Fixture"/></a:rPr><a:t> A</a:t></a:r></a:p></p:txBody></p:sp>`;
                    p.slides[0].nodes = [
                      grouped
                        ? parseGroupNode(
                            parseXml(
                              `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="1571625" cy="4286250"/><a:chOff x="0" y="0"/><a:chExt cx="1047750" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                            ),
                          )
                        : parseShapeNode(
                            parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'),
                          ),
                    ];
                    const handle = renderSlide(p, p.slides[0], {
                      fontFaces: [
                        {
                          family: 'Intrinsic Fixture',
                          source: bytes,
                          descriptors: { style: registeredStyle },
                        },
                      ],
                    });
                    document.body.append(handle.element);
                    await handle.ready;
                    const span = [...handle.element.querySelectorAll('span')].find(
                      (s) => s.textContent === 'AV AV AV',
                    )!;
                    const css = getComputedStyle(span),
                      c = document.createElement('canvas').getContext('2d')!;
                    c.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
                    const m = c.measureText('A'),
                      range = document.createRange();
                    range.selectNodeContents(span);
                    const next = [...handle.element.querySelectorAll('span')].find(
                        (s) => s.textContent === ' A',
                      )!,
                      nextCss = getComputedStyle(next);
                    c.font = `${nextCss.fontStyle} ${nextCss.fontWeight} ${nextCss.fontSize} ${nextCss.fontFamily}`;
                    variants.push({
                      registeredStyle,
                      advance: m.width,
                      right: m.actualBoundingBoxRight,
                      fontPx: parseFloat(css.fontSize),
                      nextRight: c.measureText('A').actualBoundingBoxRight,
                      rects: [...range.getClientRects()].map((r) => ({
                        x: r.x,
                        y: r.y,
                        width: r.width,
                        height: r.height,
                      })),
                      paragraphHeight: span.parentElement!.getBoundingClientRect().height,
                    });
                    handle.dispose();
                    handle.element.remove();
                  }
                  rows.push({ indicator, fit, wrap, italic, variants });
                }
          return rows;
        },
        { built, grouped },
      );
      for (const row of rows) {
        const [normal, explicitItalic] = row.variants;
        expect(normal.rects, JSON.stringify(row)).toEqual(explicitItalic.rects);
        expect(normal.paragraphHeight, JSON.stringify(row)).toBe(explicitItalic.paragraphHeight);
        expect(normal.advance, JSON.stringify(row)).toBeCloseTo(explicitItalic.advance, 2);
        if (row.italic)
          expect(normal.right / normal.fontPx, JSON.stringify(row)).toBeGreaterThan(0.7);
        else expect(normal.right / normal.fontPx, JSON.stringify(row)).toBeLessThan(0.65);
        expect(explicitItalic.right / explicitItalic.fontPx, JSON.stringify(row)).toBeLessThan(
          0.65,
        );
        expect(normal.nextRight / normal.fontPx, JSON.stringify(row)).toBeLessThan(0.65);
      }
    });
  }

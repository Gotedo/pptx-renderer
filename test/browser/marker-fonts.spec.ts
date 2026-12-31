import { expect, test } from '@playwright/test';

for (const built of [false, true])
  for (const grouped of [false, true]) {
    test(`marker fonts follow native number/character rules: built=${built}, grouped=${grouped}`, async ({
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
          const { createRenderContext } = await import('/src/renderer/RenderContext.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const { coverageFont, coverageCmap, coverageFormat12 } =
            await import('/test/fixtures/fontCoverageFont.ts');
          const bytes = coverageFont(
            coverageCmap([
              {
                platform: 3,
                encoding: 10,
                data: coverageFormat12([
                  [32, 32, 3],
                  [41, 41, 1],
                  [49, 49, 2],
                  [65, 65, 1],
                  [86, 86, 2],
                  [111, 111, 1],
                ]),
              },
            ]),
          );
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
          const rows = [];
          for (const kind of ['number', 'character'])
            for (const bulletFont of ['', '+mj-lt', 'Marker Alternate'])
              for (const bold of [false, true])
                for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit']) {
                  const p = presentation();
                  p.width = 600;
                  p.height = 500;
                  const themeFamily = createRenderContext(p, p.slides[0], new Map()).theme.majorFont
                    .latin;
                  const font = bulletFont ? `<a:buFont typeface="${bulletFont}"/>` : '';
                  const marker =
                    kind === 'number'
                      ? '<a:buAutoNum type="arabicParenR"/>'
                      : '<a:buChar char="o"/>';
                  const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="marker"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2857500" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}${fit === 'normAutofit' ? ' fontScale="90000"' : ''}/></a:bodyPr><a:lstStyle/><a:p><a:pPr marL="914400" indent="-914400">${font}${marker}<a:defRPr b="0"><a:latin typeface="${themeFamily}"/></a:defRPr></a:pPr><a:r><a:rPr sz="2400" b="${bold ? 1 : 0}"><a:latin typeface="Marker Body"/></a:rPr><a:t>A V</a:t></a:r></a:p></p:txBody></p:sp>`;
                  p.slides[0].nodes = [
                    grouped
                      ? parseGroupNode(
                          parseXml(
                            `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="4286250" cy="4286250"/><a:chOff x="0" y="0"/><a:chExt cx="2857500" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                          ),
                        )
                      : parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp')),
                  ];
                  const handle = renderSlide(p, p.slides[0], {
                    fontFaces: [...new Set(['Marker Body', 'Marker Alternate', themeFamily])].map(
                      (family) => ({ family, source: bytes }),
                    ),
                  });
                  document.body.style.fontWeight = 'bold';
                  document.body.style.fontStyle = 'italic';
                  document.body.append(handle.element);
                  await handle.ready;
                  const markerSpan = [...handle.element.querySelectorAll('span')].find(
                    (s) => s.textContent === (kind === 'number' ? '1) ' : 'o '),
                  )!;
                  const css = getComputedStyle(markerSpan),
                    paragraph = markerSpan.parentElement!,
                    box = paragraph.getBoundingClientRect();
                  const range = document.createRange();
                  range.selectNodeContents(markerSpan);
                  const canvas = document.createElement('canvas').getContext('2d')!;
                  canvas.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
                  rows.push({
                    kind,
                    bulletFont,
                    bold,
                    fit,
                    family: css.fontFamily,
                    weight: css.fontWeight,
                    style: css.fontStyle,
                    expectedFamily:
                      kind === 'number' || !bulletFont
                        ? 'Marker Body'
                        : bulletFont === '+mj-lt'
                          ? themeFamily
                          : bulletFont,
                    width:
                      range.getBoundingClientRect().width /
                      (box.width / parseFloat(getComputedStyle(paragraph).width)),
                    expectedWidth: canvas.measureText(markerSpan.textContent!).width,
                  });
                  handle.dispose();
                  handle.element.remove();
                }
          return rows;
        },
        { built, grouped },
      );
      for (const row of rows) {
        expect(row.family, JSON.stringify(row)).toContain(row.expectedFamily);
        expect(row.weight, JSON.stringify(row)).toBe(
          row.kind === 'number' && row.bold ? '700' : '400',
        );
        expect(row.style, JSON.stringify(row)).toBe('normal');
        expect(row.width, JSON.stringify(row)).toBeCloseTo(row.expectedWidth, 1);
      }
    });
  }

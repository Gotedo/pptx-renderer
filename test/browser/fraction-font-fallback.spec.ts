import { expect, test } from '@playwright/test';

for (const built of [false, true])
  for (const grouped of [false, true]) {
    test(`fraction coverage preserves primary glyphs and line boxes: built=${built}, grouped=${grouped}`, async ({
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
          for (const primaryCovers of [false, true])
            for (const provided of [false, true])
              for (const wrap of ['square', 'none'])
                for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit']) {
                  const p = presentation();
                  p.width = 600;
                  p.height = 500;
                  const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="fraction"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" lIns="0" rIns="0" tIns="0" bIns="0" horzOverflow="clip"><a:${fit}${fit === 'normAutofit' ? ' fontScale="90000"' : ''}/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:buNone/></a:pPr><a:r><a:rPr sz="2400"><a:latin typeface="Coverage Primary"/></a:rPr><a:t>A ⅛ V</a:t></a:r></a:p></p:txBody></p:sp>`;
                  p.slides[0].nodes = [
                    grouped
                      ? parseGroupNode(
                          parseXml(
                            `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="1905000" cy="2857500"/><a:chOff x="0" y="0"/><a:chExt cx="952500" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                          ),
                        )
                      : parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp')),
                  ];
                  const fontFaces = [
                    { family: 'Coverage Primary', source: coverageFont(undefined, primaryCovers) },
                  ];
                  if (provided)
                    fontFaces.push({
                      family: 'Cambria Math',
                      source: coverageFont(undefined, true),
                    });
                  const handle = renderSlide(p, p.slides[0], { fontFaces });
                  document.body.append(handle.element);
                  await handle.ready;
                  const parent = [...handle.element.querySelectorAll('span')].find(
                    (s) => s.textContent === 'A ⅛ V',
                  )!;
                  const fraction = parent.querySelector<HTMLElement>(
                    '[data-pptx-fraction-fallback]',
                  );
                  const paragraph = parent.parentElement!;
                  const before = paragraph.getBoundingClientRect().height;
                  const layoutScale =
                    paragraph.getBoundingClientRect().width /
                    parseFloat(getComputedStyle(paragraph).width);
                  const glyph = fraction
                    ? {
                        family: getComputedStyle(fraction).fontFamily,
                        line: getComputedStyle(fraction).lineHeight,
                        size: getComputedStyle(fraction).fontSize,
                        width: fraction.getBoundingClientRect().width / layoutScale,
                      }
                    : null;
                  // Replace the fraction with the same own rectangular glyph in the primary face.
                  parent.textContent = 'A A V';
                  const after = paragraph.getBoundingClientRect().height;
                  rows.push({
                    primaryCovers,
                    provided,
                    wrap,
                    fit,
                    glyph,
                    before,
                    after,
                    loaded: [...document.fonts]
                      .filter((f) => f.family.includes('Coverage') || f.family === 'Cambria Math')
                      .every((f) => f.status === 'loaded'),
                  });
                  handle.dispose();
                  handle.element.remove();
                }
          return rows;
        },
        { built, grouped },
      );
      for (const row of rows) {
        expect(row.loaded, JSON.stringify(row)).toBe(true);
        if (!row.primaryCovers && row.provided) {
          expect(row.glyph, JSON.stringify(row)).not.toBeNull();
          expect(row.glyph!.family).toBe('"Cambria Math"');
          expect(row.glyph!.line).toBe('0px');
          expect(
            Math.abs(row.glyph!.width - parseFloat(row.glyph!.size) * 0.6),
            JSON.stringify(row),
          ).toBeLessThan(0.1);
          expect(row.before, JSON.stringify(row)).toBe(row.after);
        } else expect(row.glyph, JSON.stringify(row)).toBeNull();
      }
    });
  }

import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const spacing of [110000, 150000])
    for (const mixed of [false, true])
      test(`compact autofit strut: group=${grouped}, spacing=${spacing}, mixed=${mixed}`, async ({
        page,
      }) => {
        await page.goto('/test/browser/blank.html');
        const result = await page.evaluate(
          async ({ grouped, spacing, mixed }) => {
            const { parseXml } = await import('/src/parser/XmlParser.ts');
            const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
            const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
            const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
            const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
            const ns =
              'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
            const font = '<a:latin typeface="Arial"/>';
            const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="compact"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="2857500" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square" horzOverflow="clip" vertOverflow="clip" lIns="0" rIns="0" tIns="0" bIns="0"><a:normAutofit fontScale="92500" lnSpcReduction="20000"/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="${spacing}"/></a:lnSpc><a:buNone/><a:defRPr sz="3500" b="1">${font}</a:defRPr></a:pPr><a:r><a:rPr sz="3500" b="1">${font}</a:rPr><a:t>AgQp</a:t></a:r><a:br><a:rPr sz="3500" b="1">${font}</a:rPr></a:br><a:r><a:rPr sz="3500" b="1"${mixed ? ' i="1"' : ''}>${font}</a:rPr><a:t>Again</a:t></a:r></a:p></p:txBody></p:sp>`;
            const p = presentation();
            p.width = 800;
            p.height = 600;
            p.slides[0].nodes = grouped
              ? [
                  parseGroupNode(
                    parseXml(
                      `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="4572000"/><a:chOff x="0" y="0"/><a:chExt cx="2857500" cy="2286000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                    ),
                  ),
                ]
              : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
            document.body.style.fontFamily = 'monospace';
            const h = renderSlide(p, p.slides[0]);
            document.body.append(h.element);
            await h.ready;
            const glyph = [...h.element.querySelectorAll('span')].find(
              (e) => e.textContent === 'AgQp',
            )!;
            const paragraph = glyph.parentElement!;
            const reference = document.createElement('span');
            reference.textContent = 'AgQp';
            reference.style.cssText = 'font-family:Arial;font-weight:bold;font-size:32pt';
            document.body.append(reference);
            const result = {
              glyphPt: glyph.style.fontSize,
              paragraphPt: paragraph.style.fontSize,
              family: paragraph.style.fontFamily,
              weight: paragraph.style.fontWeight,
              glyphWidth: glyph.getBoundingClientRect().width,
              referenceWidth: reference.getBoundingClientRect().width,
              lineHeight: parseFloat(getComputedStyle(paragraph).lineHeight),
              text: h.element.textContent,
            };
            reference.remove();
            h.dispose();
            h.element.remove();
            return result;
          },
          { grouped, spacing, mixed },
        );
        expect(result.glyphPt).toBe('32pt');
        expect(parseFloat(result.paragraphPt)).toBeCloseTo(32);
        expect(result.family).toContain('Arial');
        expect(result.weight).toBe('bold');
        expect(result.glyphWidth).toBeCloseTo(result.referenceWidth, 2);
        expect(result.lineHeight).toBeCloseTo(((32 * 4) / 3) * (spacing / 100000 - 0.2) * 1.2, 1);
        expect(result.text).toContain('Again');
      });

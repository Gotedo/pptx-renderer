import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const wrap of ['none', 'square'])
    for (const reset of [false, true])
      test(`autofit glyph sizes preserve paragraph input: group=${grouped}, wrap=${wrap}, reset=${reset}`, async ({
        page,
      }) => {
        await page.goto('/test/browser/blank.html');
        const result = await page.evaluate(
          async ({ grouped, wrap, reset }) => {
            const { parseXml } = await import('/src/parser/XmlParser.ts');
            const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
            const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
            const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
            const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
            const p = presentation();
            p.width = 800;
            p.height = 600;
            const ns =
              'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
            const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="autofit"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="2857500" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" horzOverflow="clip" vertOverflow="clip" lIns="0" rIns="0" tIns="0" bIns="0">${reset ? '<a:noAutofit/>' : '<a:normAutofit fontScale="92500" lnSpcReduction="10000"/>'}</a:bodyPr><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="100000"/></a:lnSpc><a:buNone/></a:pPr><a:r><a:rPr sz="3500"><a:latin typeface="Arial"/></a:rPr><a:t>Ag</a:t></a:r><a:br><a:rPr sz="3500"/></a:br><a:r><a:rPr sz="3500"><a:latin typeface="Arial"/></a:rPr><a:t>Test</a:t></a:r></a:p><a:p><a:pPr><a:buNone/></a:pPr><a:r><a:rPr sz="2000"><a:latin typeface="Arial"/></a:rPr><a:t>Second</a:t></a:r></a:p></p:txBody></p:sp>`;
            const parsed = parseShapeNode(
              parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'),
            );
            if (reset)
              parsed.textBody!.layoutBodyProperties = parseXml(
                '<bodyPr><normAutofit fontScale="92500"/></bodyPr>',
              );
            // Store the inherited reset fixture in the group's XML, matching the child parse path.
            if (grouped) {
              const group = parseGroupNode(
                parseXml(
                  `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="4572000"/><a:chOff x="0" y="0"/><a:chExt cx="2857500" cy="2286000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                ),
              );
              p.slides[0].nodes = [group];
            } else p.slides[0].nodes = [parsed];
            const handle = renderSlide(p, p.slides[0]);
            document.body.style.fontFamily = 'Times New Roman';
            document.body.append(handle.element);
            await handle.ready;
            await document.fonts.ready;
            const glyph = [...handle.element.querySelectorAll('span')].find(
              (e) => e.textContent === 'Ag',
            )!;
            const second = [...handle.element.querySelectorAll('span')].find(
              (e) => e.textContent === 'Second',
            )!;
            const reference = document.createElement('span');
            reference.textContent = 'Ag';
            reference.style.cssText = `position:absolute;font-family:Arial;font-size:${reset ? 35 : 32}pt;`;
            document.body.append(reference);
            const result = {
              glyphPt: glyph.style.fontSize,
              paragraphPt: glyph.parentElement!.style.fontSize,
              secondPt: second.style.fontSize,
              width: glyph.getBoundingClientRect().width,
              referenceWidth: reference.getBoundingClientRect().width,
              text: handle.element.textContent,
              paragraphCount: glyph.parentElement!.parentElement!.children.length,
            };
            reference.remove();
            handle.dispose();
            handle.element.remove();
            return result;
          },
          { grouped, wrap, reset },
        );
        expect(result.glyphPt).toBe(reset ? '35pt' : '32pt');
        expect(result.paragraphPt).toBe(reset ? '35pt' : '32.375pt');
        expect(result.secondPt).toBe(reset ? '20pt' : '19pt');
        expect(result.width).toBeCloseTo(result.referenceWidth, 2);
        expect(result.text).toContain('Test');
        expect(result.text).toContain('Second');
        expect(result.paragraphCount).toBe(2);
      });

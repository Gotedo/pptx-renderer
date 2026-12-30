import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const margin of [0, 36, 108])
    for (const clip of [false, true])
      test(`hanging list preserves continuation margin: group=${grouped}, margin=${margin}, clip=${clip}`, async ({
        page,
      }) => {
        await page.goto('/test/browser/blank.html');
        const result = await page.evaluate(
          async ({ grouped, margin, clip }) => {
            const { parseXml } = await import('/src/parser/XmlParser.ts');
            const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
            const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
            const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
            const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
            const ns =
              'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
            const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Hanging"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="952500"/><a:ext cx="3810000" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" rIns="0" tIns="0" bIns="0" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="clip"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr marL="${margin * 9525}" indent="-914400"><a:buAutoNum type="arabicParenR"/><a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr sz="2000"><a:latin typeface="Arial"/></a:rPr><a:t>Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu</a:t></a:r></a:p></p:txBody></p:sp>`;
            const p = presentation();
            p.width = p.height = 1200;
            p.slides[0].nodes = grouped
              ? [
                  parseGroupNode(
                    parseXml(
                      `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="11430000" cy="11430000"/><a:chOff x="0" y="0"/><a:chExt cx="11430000" cy="11430000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                    ),
                  ),
                ]
              : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
            const h = renderSlide(p, p.slides[0]);
            document.body.append(h.element);
            await h.ready;
            const glyph = [...h.element.querySelectorAll('span')].find((e) =>
              e.textContent?.startsWith('Alpha'),
            )!;
            const paragraph = glyph.parentElement!;
            const rects = [];
            for (let i = 0; i < glyph.firstChild!.textContent!.length; i++) {
              const range = document.createRange();
              range.setStart(glyph.firstChild!, i);
              range.setEnd(glyph.firstChild!, i + 1);
              const rect = range.getBoundingClientRect();
              rects.push({ x: rect.x, y: rect.y });
            }
            const first = rects[0];
            const secondY = rects.find((r) => r.y > first.y + 1)!.y;
            const secondX = Math.min(
              ...rects.filter((r) => Math.abs(r.y - secondY) < 1).map((r) => r.x),
            );
            const origin = paragraph.getBoundingClientRect().left;
            const marker = paragraph.firstElementChild as HTMLElement;
            const result = {
              first: first.x - origin,
              second: secondX - origin,
              marker: marker.getBoundingClientRect().left - origin,
              scroll: paragraph.scrollWidth,
              client: paragraph.clientWidth,
            };
            h.dispose();
            h.element.remove();
            return result;
          },
          { grouped, margin, clip },
        );
        const scale = 1;
        expect(result.first).toBeCloseTo(Math.max(margin, 96) * scale, 1);
        expect(result.second).toBeCloseTo(margin * scale, 1);
        expect(result.marker).toBeCloseTo(Math.max(0, margin - 96) * scale, 1);
        expect(result.scroll).toBeLessThanOrEqual(result.client + 1);
      });

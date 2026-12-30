import { expect, test } from '@playwright/test';

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    for (const count of [1, 2])
      test(`default tab grid: group=${grouped}, fit=${fit}, count=${count}`, async ({ page }) => {
        await page.goto('/test/browser/blank.html');
        const offsets = await page.evaluate(
          async ({ grouped, fit, count }) => {
            const { parseXml } = await import('/src/parser/XmlParser.ts');
            const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
            const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
            const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
            const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
            const ns =
              'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
            const paragraphs = [44, 64, 96]
              .map(
                (interval) =>
                  `<a:p><a:pPr marL="0" indent="0" defTabSz="${interval * 9525}"/><a:r><a:rPr sz="2400" kern="0"><a:latin typeface="Arial"/></a:rPr><a:t>${interval === 96 ? '' : 'AB'}</a:t></a:r><a:r><a:rPr sz="2400"><a:latin typeface="Arial"/></a:rPr><a:t>${'\t'.repeat(interval === 96 ? 4 : count)}</a:t></a:r><a:r><a:rPr sz="2400"><a:latin typeface="Arial"/></a:rPr><a:t>X</a:t></a:r></a:p>`,
              )
              .join('');
            const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Default tabs"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="10449371" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="square" horzOverflow="clip" vertOverflow="clip" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
            const p = presentation();
            p.slides[0].nodes = grouped
              ? [
                  parseGroupNode(
                    parseXml(
                      `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="20898742" cy="10449371"/><a:chOff x="0" y="0"/><a:chExt cx="10449371" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                    ),
                  ),
                ]
              : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
            const h = renderSlide(p, p.slides[0]);
            document.body.append(h.element);
            await h.ready;
            const result = [...h.element.querySelectorAll('span')]
              .filter((s) => s.textContent === 'X')
              .map((s) => {
                const paragraph = s.parentElement!;
                const scale =
                  paragraph.getBoundingClientRect().width /
                  parseFloat(getComputedStyle(paragraph).width);
                return (
                  (s.getBoundingClientRect().left - paragraph.getBoundingClientRect().left) / scale
                );
              });
            h.dispose();
            h.element.remove();
            return result;
          },
          { grouped, fit, count },
        );
        expect(offsets[0]).toBeCloseTo(44 * count, 1);
        expect(offsets[1]).toBeCloseTo(64 * count, 1);
        expect(offsets[2]).toBeCloseTo(384, 1);
      });

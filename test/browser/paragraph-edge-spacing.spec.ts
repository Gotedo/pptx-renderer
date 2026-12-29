import { expect, test } from '@playwright/test';

test('first/last paragraph spacing follows bodyPr in anchored, grouped and autofit text', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const rows = [];
    for (const grouped of [false, true])
      for (const count of [1, 2])
        for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
          for (const anchor of ['t', 'ctr', 'b']) {
            const samples = [];
            for (const flag of [0, 1]) {
              const paragraph =
                '<a:p><a:pPr><a:spcBef><a:spcPts val="1200"/></a:spcBef><a:spcAft><a:spcPts val="1400"/></a:spcAft></a:pPr><a:r><a:rPr sz="1200"><a:latin typeface="Arial"/></a:rPr><a:t>Edge label</a:t></a:r></a:p>';
              const shape = `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Edges"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3048000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr spcFirstLastPara="${flag}" anchor="${anchor}" wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/>${paragraph.repeat(count)}</p:txBody></p:sp>`;
              const p = presentation();
              p.slides[0].nodes = [
                grouped
                  ? parseGroupNode(
                      parseXml(
                        `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3048000" cy="2286000"/><a:chOff x="0" y="0"/><a:chExt cx="3048000" cy="2286000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                      ),
                    )
                  : parseShapeNode(parseXml(shape)),
              ];
              const h = renderSlide(p, p.slides[0], { pdfjs: false });
              document.body.appendChild(h.element);
              await h.ready;
              const spans = [...h.element.querySelectorAll('span')];
              const root = h.element.getBoundingClientRect();
              samples.push({
                firstTop: spans[0].getBoundingClientRect().top - root.top,
                firstBefore: getComputedStyle(spans[0].parentElement!).marginTop,
                lastAfter: getComputedStyle(spans.at(-1)!.parentElement!).marginBottom,
              });
              h.dispose();
              h.element.remove();
            }
            rows.push({ grouped, count, fit, anchor, samples });
          }
    return rows;
  });
  for (const row of rows) {
    expect(row.samples[0].firstBefore, JSON.stringify(row)).toBe('0px');
    expect(row.samples[0].lastAfter, JSON.stringify(row)).toBe('0px');
    expect(parseFloat(row.samples[1].firstBefore), JSON.stringify(row)).toBeCloseTo(16, 2);
    expect(parseFloat(row.samples[1].lastAfter), JSON.stringify(row)).toBeCloseTo(56 / 3, 2);
    const delta = row.anchor === 't' ? 16 : row.anchor === 'b' ? -56 / 3 : (16 - 56 / 3) / 2;
    expect(row.samples[1].firstTop - row.samples[0].firstTop, JSON.stringify(row)).toBeCloseTo(
      delta,
      1,
    );
  }
});

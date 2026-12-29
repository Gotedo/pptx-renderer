import { expect, test } from '@playwright/test';

test('trailing soft breaks retain inherited line metrics inside shape text containers', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const rows = [];
    for (const wrap of ['square', 'none'])
      for (const anchor of ['t', 'ctr', 'b'])
        for (const autofit of ['spAutoFit', 'noAutofit', 'normAutofit'])
          for (const spacing of ['<a:spcPct val="130000"/>', '<a:spcPts val="2400"/>']) {
            const heights: Record<string, number> = {};
            for (const mode of ['plain', 'middle', 'terminal', 'explicit', 'consecutive']) {
              const run = '<a:r><a:t>Label</a:t></a:r>';
              const contents =
                mode === 'plain'
                  ? run
                  : mode === 'middle'
                    ? `${run}<a:br/>${run}`
                    : `${run}<a:br/>${mode === 'consecutive' ? '<a:br/>' : ''}`;
              const p = presentation();
              p.slides[0].nodes = [
                parseShapeNode(
                  parseXml(
                    `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="break matrix"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="2743200"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr wrap="${wrap}" anchor="${anchor}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${autofit}/></a:bodyPr><a:lstStyle><a:lvl1pPr><a:lnSpc>${spacing}</a:lnSpc><a:defRPr sz="1200"><a:latin typeface="Arial"/></a:defRPr></a:lvl1pPr></a:lstStyle><a:p>${contents}<a:endParaRPr${mode === 'explicit' ? ' sz="1200"' : ''}/></a:p><a:p><a:r><a:t>Following paragraph</a:t></a:r></a:p></p:txBody></p:sp>`,
                  ),
                ),
              ];
              const h = renderSlide(p, p.slides[0], { pdfjs: false });
              document.body.appendChild(h.element);
              await h.ready;
              const text = Array.from(h.element.querySelectorAll('span')).find(
                (span) => span.textContent === 'Label',
              )!;
              const parent = text.parentElement!;
              const paragraph =
                parent.style.boxSizing === 'border-box' ? parent : parent.parentElement!;
              heights[mode] = paragraph.getBoundingClientRect().height;
              h.dispose();
              h.element.remove();
            }
            rows.push({ wrap, anchor, autofit, spacing, heights });
          }
    return rows;
  });
  for (const row of rows) {
    const h = row.heights;
    expect(h.terminal, JSON.stringify(row)).toBeCloseTo(h.explicit, 1);
    expect(h.terminal, JSON.stringify(row)).toBeCloseTo(h.middle, 1);
    expect(h.terminal, JSON.stringify(row)).toBeGreaterThan(h.plain * 1.8);
    expect(h.consecutive, JSON.stringify(row)).toBeGreaterThan(h.terminal * 1.4);
  }
});

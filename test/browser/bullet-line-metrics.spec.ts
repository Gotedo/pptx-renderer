import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

test('bullet font and size preserve horizontal paragraph baselines through shape layout', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const tall = new FontFace('TallBulletMetrics', 'local(Arial)', {
      ascentOverride: '250%',
      descentOverride: '100%',
      lineGapOverride: '0%',
    });
    document.fonts.add(await tall.load());
    const rows = [];
    try {
      for (const grouped of [false, true])
        for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
          for (const alignment of ['l', 'ctr', 'r'])
            for (const wrapped of [false, true])
              for (const anchor of ['t', 'ctr', 'b']) {
                const samples = [];
                for (const variant of ['ordinary', 'tall']) {
                  const p = presentation();
                  const hanging = true;
                  const width = wrapped ? 2286000 : 6096000;
                  const paragraphs = [
                    wrapped
                      ? 'First instruction wraps through several words in this paragraph'
                      : 'First instruction',
                    'Following instruction',
                  ]
                    .map(
                      (text) =>
                        `<a:p><a:pPr algn="${alignment}"${hanging ? ' marL="171450" indent="-171450"' : ''}><a:lnSpc><a:spcPct val="130000"/></a:lnSpc><a:buSzPct val="${variant === 'tall' ? 200000 : 100000}"/><a:buFont typeface="${variant === 'tall' ? 'TallBulletMetrics' : 'Arial'}"/><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="1000"><a:latin typeface="Arial"/></a:rPr><a:t>${text}</a:t></a:r></a:p>`,
                    )
                    .join('');
                  const shape = `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Bullet metrics"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${anchor}" wrap="square" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
                  p.slides[0].nodes = [
                    grouped
                      ? parseGroupNode(
                          parseXml(
                            `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="2286000"/><a:chOff x="0" y="0"/><a:chExt cx="${width}" cy="2286000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                          ),
                        )
                      : parseShapeNode(parseXml(shape)),
                  ];
                  const h = renderSlide(p, p.slides[0], { pdfjs: false });
                  document.body.appendChild(h.element);
                  await h.ready;
                  const root = h.element.getBoundingClientRect();
                  samples.push(
                    [...h.element.querySelectorAll('span')]
                      .filter((span) => span.textContent!.includes('instruction'))
                      .map((span) => ({
                        top: span.getBoundingClientRect().top - root.top,
                        height: span.parentElement!.getBoundingClientRect().height,
                      })),
                  );
                  h.dispose();
                  h.element.remove();
                }
                rows.push({ grouped, fit, alignment, wrapped, anchor, samples });
              }
    } finally {
      document.fonts.delete(tall);
    }
    return rows;
  });
  for (const row of rows) expect(row.samples[1], JSON.stringify(row)).toEqual(row.samples[0]);
});

test('centered gutter paints its bullet at the text baseline with inherited color and font', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const frames = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const p = presentation();
    p.slides[0].nodes = [
      parseShapeNode(
        parseXml(
          '<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Visible marker"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6096000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="ctr"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr" marL="342900" indent="-342900"><a:lnSpc><a:spcPct val="130000"/></a:lnSpc><a:buClr><a:srgbClr val="FF0000"/></a:buClr><a:buSzPct val="200000"/><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr><a:r><a:rPr sz="1200"><a:latin typeface="Arial"/></a:rPr><a:t>Visible instruction</a:t></a:r></a:p></p:txBody></p:sp>',
        ),
      ),
    ];
    const h = renderSlide(p, p.slides[0], { pdfjs: false });
    h.element.id = 'visible-bullet';
    document.body.appendChild(h.element);
    await h.ready;
    const bullet = h.element.querySelector('span')!;
    const glyph = bullet.querySelector('text')!;
    const marker = document.createElement('span');
    Object.assign(marker.style, { display: 'inline-block', width: '0px', height: '0px' });
    bullet.parentElement!.appendChild(marker);
    const baseline = marker.getBoundingClientRect().top;
    marker.remove();
    return {
      bullet: bullet.getBoundingClientRect().toJSON(),
      baseline,
      family: getComputedStyle(glyph).fontFamily,
      color: getComputedStyle(glyph).fill,
      size: getComputedStyle(glyph).fontSize,
    };
  });
  expect(frames.family).toContain('Arial');
  expect(frames.color).toBe('rgb(255, 0, 0)');
  expect(frames.size).toBe('32px');
  expect(frames.bullet.y).toBeCloseTo(frames.baseline, 1);
  const png = PNG.sync.read(
    await page.screenshot({
      clip: {
        x: frames.bullet.x,
        y: frames.baseline - 32,
        width: frames.bullet.width,
        height: 40,
      },
    }),
  );
  let redPixels = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i] > 180 && png.data[i + 1] < 80 && png.data[i + 2] < 80) redPixels++;
  }
  expect(redPixels).toBeGreaterThan(15);
});

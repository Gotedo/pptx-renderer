import { expect, test } from '@playwright/test';

for (const mode of ['source', 'built'])
  for (const anchor of ['ctr', 'b']) {
    test(`${mode} multiline native glyph grid follows ${anchor} anchors`, async ({ page }) => {
      await page.goto('/test/browser/blank.html');
      const rows = await page.evaluate(
        async ({ mode, anchor }) => {
          const { renderSlide } =
            mode === 'source'
              ? await import('/src/renderer/SlideRenderer.ts')
              : await import('/dist/aiden0z-pptx-renderer.browser.es.js');
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
          const output = [];
          for (const points of [20, 36])
            for (const zoom of [1, 1.5])
              for (const flow of ['wrap', 'soft', 'paragraphs'])
                for (const clip of [false, true]) {
                  const p = presentation();
                  p.width = 600;
                  p.height = 500;
                  const ns =
                    'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                  const props = `<a:pPr algn="ctr"><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/><a:defRPr sz="${points * 100}" kern="0"><a:latin typeface="Anchor Grid Fixture"/></a:defRPr></a:pPr>`;
                  const run = (text: string) =>
                    `<a:r><a:rPr sz="${points * 100}" kern="0"><a:solidFill><a:srgbClr val="002060"/></a:solidFill><a:latin typeface="Anchor Grid Fixture"/></a:rPr><a:t xml:space="preserve">${text}</a:t></a:r>`;
                  const paras =
                    flow === 'paragraphs'
                      ? Array.from({ length: 3 }, () => `<a:p>${props}${run('AV ')}</a:p>`).join('')
                      : `<a:p>${props}${flow === 'wrap' ? run('AV AV AV ') : run('AV ') + '<a:br/>' + run('AV ') + '<a:br/>' + run('AV ')}</a:p>`;
                  const y = Math.round(25.17 * 9525),
                    height = Math.round(200.42 * 9525);
                  p.slides[0].nodes = [
                    parseShapeNode(
                      parseXml(
                        `<p:sp ${ns}><p:nvSpPr><p:cNvPr id="1" name="Anchored grid"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="286989" y="${y}"/><a:ext cx="${(flow === 'wrap' ? 90 : 300) * 9525}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${anchor}" wrap="${flow === 'wrap' ? 'square' : 'none'}" spcFirstLastPara="0" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`,
                      ),
                    ),
                  ];
                  const calls: {
                    canvas: HTMLCanvasElement;
                    x: number;
                    y: number;
                    a: number;
                    d: number;
                    text: string;
                  }[] = [];
                  const original = CanvasRenderingContext2D.prototype.fillText;
                  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth?) {
                    const t = this.getTransform();
                    calls.push({ canvas: this.canvas, x, y, a: t.a, d: t.d, text });
                    return maxWidth === undefined
                      ? original.call(this, text, x, y)
                      : original.call(this, text, x, y, maxWidth);
                  };
                  const before = document.fonts.size;
                  const h = renderSlide(p, p.slides[0], {
                    fontFaces: [{ family: 'Anchor Grid Fixture', source: coverageFont() }],
                  });
                  h.element.style.transform = `scale(${zoom})`;
                  h.element.style.transformOrigin = '0 0';
                  document.body.append(h.element);
                  try {
                    await h.ready;
                  } finally {
                    CanvasRenderingContext2D.prototype.fillText = original;
                  }

                  const root = h.element.getBoundingClientRect();
                  const glyphs = calls
                    .filter((c) => c.text === 'A' && h.element.contains(c.canvas))
                    .map((c) => {
                      const r = c.canvas.getBoundingClientRect();
                      return {
                        x: (r.x - root.x + (c.x * c.a * r.width) / c.canvas.width) / zoom,
                        y: (r.y - root.y + (c.y * c.d * r.height) / c.canvas.height) / zoom,
                      };
                    });
                  const line = points * 1.6 * 1.5,
                    descent = points * 1.6 * 0.2,
                    block = 3 * line - Math.max(0, line * 0.25 - descent);
                  const origin =
                    y / 9525 + 4.8 + (height / 9525 - 9.6 - block) * (anchor === 'ctr' ? 0.5 : 1);
                  const expectedY = Array.from(
                    { length: 3 },
                    (_, i) =>
                      (Math.round(root.y + (origin + Math.round(line * 0.75 + i * line)) * zoom) -
                        root.y) /
                      zoom,
                  );
                  const advance = Math.round((600 * points * 8) / 1000) / 6;
                  const expectedX =
                    Math.floor(
                      (286989 / 9525 + ((flow === 'wrap' ? 90 : 300) - 2 * advance) / 2) *
                        (points <= 25 ? 2 : 1),
                    ) / (points <= 25 ? 2 : 1);
                  const canvases = [...h.element.querySelectorAll('canvas')];
                  output.push({
                    points,
                    zoom,
                    flow,
                    clip,
                    glyphs,
                    expectedY,
                    expectedX,
                    canvases: canvases.length,
                    text: h.element.textContent,
                    scroll: h.element.scrollWidth === h.element.clientWidth,
                    safe: canvases.every(
                      (c) =>
                        c.getAttribute('aria-hidden') === 'true' &&
                        c.style.pointerEvents === 'none',
                    ),
                    clipped:
                      !clip ||
                      canvases.every(
                        (c) =>
                          c.parentElement!.style.overflowX === 'clip' &&
                          c.parentElement!.style.overflowY === 'clip',
                      ),
                  });
                  h.dispose();
                  h.element.remove();
                  if (document.fonts.size !== before) throw Error('Font resources leaked');
                }
          return output;
        },
        { mode, anchor },
      );
      for (const row of rows) {
        expect(row.glyphs, JSON.stringify(row)).toHaveLength(3);
        expect(row.canvases, JSON.stringify(row)).toBe(row.flow === 'paragraphs' ? 3 : 1);
        for (let i = 0; i < 3; i++) {
          expect(row.glyphs[i].x, JSON.stringify(row)).toBeCloseTo(row.expectedX, 1);
          expect(row.glyphs[i].y, JSON.stringify(row)).toBeCloseTo(row.expectedY[i], 1);
        }
        expect(row.text?.replace(/\s/gu, ''), JSON.stringify(row)).toBe('AVAVAV');
        expect(row.scroll && row.safe && row.clipped, JSON.stringify(row)).toBe(true);
      }
    });
  }

for (const mode of ['source', 'built']) {
  test(`${mode} anchored paint keeps unsupported parent blocks in DOM`, async ({ page }) => {
    await page.goto('/test/browser/blank.html');
    const rows = await page.evaluate(async (mode) => {
      const { renderSlide } =
        mode === 'source'
          ? await import('/src/renderer/SlideRenderer.ts')
          : await import('/dist/aiden0z-pptx-renderer.browser.es.js');
      const { parseXml } = await import('/src/parser/XmlParser.ts');
      const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
      const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
      const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
      const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
      const ns =
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
      const output = [];
      for (const variant of [
        'underline',
        'missing',
        'synthetic',
        'mixed-size',
        'varied',
        'leading',
        'trailing-empty',
        'override',
        'group',
        'rotated',
        'translated',
        'border',
        'detached',
        'aborted',
      ]) {
        const p = presentation();
        p.width = 600;
        p.height = 500;
        const paras =
          Array.from(
            { length: 3 },
            (_, i) =>
              `<a:p><a:pPr><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft><a:buNone/><a:defRPr sz="2000"><a:latin typeface="Atomic Anchor Fixture"/></a:defRPr></a:pPr>${variant === 'leading' && i === 1 ? '<a:r><a:rPr sz="2000"/><a:t></a:t></a:r>' : ''}<a:r><a:rPr sz="${variant === 'varied' && i === 1 ? 2400 : 2000}"${variant === 'underline' && i === 1 ? ' u="sng"' : ''}${variant === 'synthetic' && i === 1 ? ' b="1"' : ''}><a:solidFill><a:srgbClr val="002060"/></a:solidFill><a:latin typeface="Atomic Anchor Fixture"/></a:rPr><a:t>${variant === 'missing' && i === 1 ? 'AVÉ' : 'AV'}</a:t></a:r>${variant === 'mixed-size' && i === 1 ? '<a:r><a:rPr sz="2400"><a:latin typeface="Atomic Anchor Fixture"/></a:rPr><a:t>AV</a:t></a:r>' : ''}</a:p>`,
          ).join('') +
          (variant === 'trailing-empty'
            ? '<a:p><a:pPr><a:defRPr sz="2000"><a:latin typeface="Atomic Anchor Fixture"/></a:defRPr></a:pPr></a:p>'
            : '');
        const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Atomic anchor"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${variant === 'rotated' ? ' rot="600000"' : ''}><a:off x="286989" y="239744"/><a:ext cx="2857500" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="b" wrap="none" spcFirstLastPara="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
        p.slides[0].nodes =
          variant === 'group'
            ? [
                parseGroupNode(
                  parseXml(
                    `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="4762500"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="4762500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                  ),
                ),
              ]
            : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
        const before = document.fonts.size;
        const h = renderSlide(p, p.slides[0], {
          fontFaces: [
            {
              family: 'Atomic Anchor Fixture',
              source: coverageFont(),
              ...(variant === 'override'
                ? {
                    descriptors: {
                      ascentOverride: '150%',
                      descentOverride: '50%',
                      lineGapOverride: '0%',
                    },
                  }
                : {}),
            },
          ],
        });
        const spans = [...h.element.querySelectorAll('span')].filter((s) =>
          s.textContent?.startsWith('AV'),
        );
        const frame = spans[0].parentElement!.parentElement!;
        if (variant === 'translated') frame.parentElement!.style.transform = 'translateY(10px)';
        if (variant === 'border') frame.style.border = '2px solid transparent';
        if (variant !== 'detached') document.body.append(h.element);
        if (variant === 'aborted') h.dispose();
        const original = CanvasRenderingContext2D.prototype.fillText;
        const calls: { canvas: HTMLCanvasElement; y: number; scale: number }[] = [];
        CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth?) {
          if (text === 'A') calls.push({ canvas: this.canvas, y, scale: this.getTransform().d });
          return maxWidth === undefined
            ? original.call(this, text, x, y)
            : original.call(this, text, x, y, maxWidth);
        };
        try {
          await h.ready;
        } finally {
          CanvasRenderingContext2D.prototype.fillText = original;
        }
        const detached = !h.element.isConnected;
        if (detached) document.body.append(h.element);
        output.push({
          variant,
          baselines: calls
            .filter((c) => h.element.contains(c.canvas))
            .map((c) => {
              const b = c.canvas.getBoundingClientRect();
              return (
                b.y -
                h.element.getBoundingClientRect().y +
                (c.y * c.scale * b.height) / c.canvas.height
              );
            }),
          canvases: h.element.querySelectorAll('canvas').length,
          text: h.element.textContent,
          retained: spans.every((s) => s.style.webkitTextFillColor !== 'transparent'),
          detached,
        });
        h.dispose();
        h.element.remove();
        if (document.fonts.size !== before) throw Error('Font resource leak: ' + variant);
      }
      return output;
    }, mode);
    for (const row of rows) {
      expect(row.canvases, JSON.stringify(row)).toBe(
        ['detached', 'varied'].includes(row.variant) ? 3 : 0,
      );
      expect(row.retained, JSON.stringify(row)).toBe(!['detached', 'varied'].includes(row.variant));
      expect(row.text, JSON.stringify(row)).toContain('AV');
      if (row.variant === 'varied' || row.variant === 'detached') {
        const expected = row.variant === 'varied' ? [108, 163, 214] : [118, 166, 214];
        expect(row.baselines).toHaveLength(3);
        // Different font-size faces can settle in a different paint-call order.
        const physicalRows = [...row.baselines].sort((a, b) => a - b);
        for (let i = 0; i < 3; i++)
          expect(physicalRows[i], JSON.stringify(row)).toBeCloseTo(expected[i], 1);
      }
      expect(row.detached, JSON.stringify(row)).toBe(row.variant === 'detached');
    }
  });
}

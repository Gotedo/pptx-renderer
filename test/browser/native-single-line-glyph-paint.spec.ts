import { expect, test } from '@playwright/test';

for (const mode of ['source', 'built']) {
  for (const anchor of ['t', 'ctr', 'b']) {
    test(`${mode} single-line paint uses the authored frame once: ${anchor}`, async ({ page }) => {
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
          const original = CanvasRenderingContext2D.prototype.fillText;
          const calls: {
            canvas: HTMLCanvasElement;
            text: string;
            x: number;
            a: number;
            font: string;
          }[] = [];
          CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth?) {
            calls.push({ canvas: this.canvas, text, x, a: this.getTransform().a, font: this.font });
            return maxWidth === undefined
              ? original.call(this, text, x, y)
              : original.call(this, text, x, y, maxWidth);
          };
          try {
            for (const zoom of [1, 1.5])
              for (const alignment of ['l', 'ctr', 'r']) {
                const p = presentation();
                p.width = 600;
                p.height = 400;
                const ns =
                  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
                p.slides[0].nodes = [
                  parseShapeNode(
                    parseXml(
                      `<p:sp ${ns}><p:nvSpPr><p:cNvPr id="1" name="Exact frame"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="286989" y="239744"/><a:ext cx="2855062" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${anchor}" wrap="none" lIns="91440" rIns="91440" tIns="45720" bIns="45720"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="${alignment}"><a:buNone/><a:defRPr sz="2000"><a:latin typeface="Single Line Fixture"/></a:defRPr></a:pPr><a:r><a:rPr sz="2000"><a:solidFill><a:srgbClr val="002060"/></a:solidFill><a:latin typeface="Single Line Fixture"/></a:rPr><a:t>AV</a:t></a:r></a:p></p:txBody></p:sp>`,
                    ),
                  ),
                ];
                const beforeFonts = document.fonts.size;
                const h = renderSlide(p, p.slides[0], {
                  fontFaces: [{ family: 'Single Line Fixture', source: coverageFont() }],
                });
                h.element.style.transform = `scale(${zoom})`;
                h.element.style.transformOrigin = '0 0';
                document.body.append(h.element);
                await h.ready;
                const root = h.element.getBoundingClientRect();
                const painted = calls.filter((c) => h.element.contains(c.canvas));
                const glyph = painted.find((c) => c.text === 'A');
                const bounds = glyph?.canvas.getBoundingClientRect();
                const nativeLeft = 286989 / 9525 + 9.6;
                const width = 2855062 / 9525 - 19.2;
                const factor = alignment === 'ctr' ? 0.5 : alignment === 'r' ? 1 : 0;
                const expected = Math.floor((nativeLeft + (width - 32) * factor) * 2) / 2;
                const x =
                  glyph && bounds
                    ? (bounds.x -
                        root.x +
                        (glyph.x * glyph.a * bounds.width) / glyph.canvas.width) /
                      zoom
                    : null;
                const canvases = [...h.element.querySelectorAll('canvas')];
                const run = [...h.element.querySelectorAll('span')].find(
                  (e) => e.textContent === 'AV',
                )!;
                const range = document.createRange();
                range.selectNodeContents(run);
                const row = {
                  zoom,
                  alignment,
                  expected,
                  x,
                  painted: painted.map((c) => c.text),
                  font: glyph?.font,
                  canvases: canvases.length,
                  text: h.element.textContent,
                  domWidth: range.getBoundingClientRect().width / zoom,
                  safe: canvases.every(
                    (c) =>
                      c.getAttribute('aria-hidden') === 'true' && c.style.pointerEvents === 'none',
                  ),
                  noScrollbar: h.element.scrollWidth === h.element.clientWidth,
                };
                h.dispose();
                h.element.remove();
                output.push({ ...row, remainingFonts: document.fonts.size - beforeFonts });
              }
          } finally {
            CanvasRenderingContext2D.prototype.fillText = original;
          }
          return output;
        },
        { mode, anchor },
      );
      for (const row of rows) {
        expect(row.painted, JSON.stringify(row)).toEqual(['A', 'V']);
        expect(row.canvases, JSON.stringify(row)).toBe(1);
        expect(row.x, JSON.stringify(row)).not.toBeNull();
        expect(row.x!, JSON.stringify(row)).toBeCloseTo(row.expected, 1);
        expect(row.font).toContain('27px');
        expect(row.text).toBe('AV');
        expect(row.domWidth).toBeCloseTo(32, 1);
        expect(row.safe && row.noScrollbar).toBe(true);
        expect(row.remainingFonts).toBe(0);
      }
    });
  }

  test(`${mode} single-line paint retains opt-outs and host layout`, async ({ page }) => {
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
        'adjacent',
        'clip',
        'highlight',
        'detached',
        'translate',
        'resize',
        'wrap',
        'break',
        'underline',
        'outline',
        'shadow',
        'group',
        'rotate',
        'override',
        'synthetic',
        'missing',
        'shrink',
        'aborted',
      ]) {
        const p = presentation();
        p.width = 600;
        p.height = 400;
        const text =
          variant === 'missing' ? 'AVÉ' : variant === 'wrap' ? 'AV AV AV AV AV AV' : 'AV';
        const run = `<a:r><a:rPr sz="2000"${variant === 'underline' ? ' u="sng"' : ''}${variant === 'synthetic' ? ' b="1"' : ''}><a:solidFill><a:srgbClr val="002060"/></a:solidFill>${variant === 'outline' ? '<a:ln w="9525"><a:solidFill><a:srgbClr val="002060"/></a:solidFill></a:ln>' : ''}${variant === 'highlight' ? '<a:highlight><a:srgbClr val="FFFF00"/></a:highlight>' : ''}<a:latin typeface="Single Line Lifecycle"/></a:rPr><a:t>${text}</a:t></a:r>`;
        const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Lifecycle"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm${variant === 'rotate' ? ' rot="600000"' : ''}><a:off x="286989" y="239744"/><a:ext cx="${variant === 'wrap' ? 609600 : 2855062}" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="b" wrap="${variant === 'wrap' ? 'square' : 'none'}" horzOverflow="${variant === 'clip' ? 'clip' : 'overflow'}" vertOverflow="${variant === 'clip' ? 'clip' : 'overflow'}">${variant === 'shrink' ? '<a:normAutofit fontScale="80000"/>' : '<a:noAutofit/>'}</a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"><a:buNone/><a:defRPr sz="2000"${variant === 'synthetic' ? ' b="1"' : ''}><a:latin typeface="Single Line Lifecycle"/></a:defRPr></a:pPr>${run}${variant === 'adjacent' ? run : variant === 'break' ? '<a:br/>' + run : ''}</a:p></p:txBody></p:sp>`;
        p.slides[0].nodes =
          variant === 'group'
            ? [
                parseGroupNode(
                  parseXml(
                    `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="3810000"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="3810000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                  ),
                ),
              ]
            : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
        const beforeFonts = document.fonts.size;
        const h = renderSlide(p, p.slides[0], {
          fontFaces: [
            {
              family: 'Single Line Lifecycle',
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
        const span = [...h.element.querySelectorAll('span')].find((e) => e.textContent === text)!;
        const frame = span.parentElement!.parentElement!;
        if (variant === 'translate') frame.parentElement!.style.transform = 'translateX(10px)';
        if (variant === 'resize') frame.parentElement!.style.width = '350px';
        if (variant === 'shadow') span.style.textShadow = '1px 1px black';
        if (variant !== 'detached') document.body.append(h.element);
        if (variant === 'aborted') h.dispose();
        const hostChanged = variant === 'translate' || variant === 'resize';
        const original = CanvasRenderingContext2D.prototype.fillText;
        let glyph: { canvas: HTMLCanvasElement; x: number; scale: number } | undefined;
        if (hostChanged) {
          CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth?) {
            if (text === 'A') glyph = { canvas: this.canvas, x, scale: this.getTransform().a };
            return maxWidth === undefined
              ? original.call(this, text, x, y)
              : original.call(this, text, x, y, maxWidth);
          };
        }
        try {
          await h.ready;
        } finally {
          if (hostChanged) CanvasRenderingContext2D.prototype.fillText = original;
        }
        const detached = !h.element.isConnected;
        if (detached) document.body.append(h.element);
        const canvases = [...h.element.querySelectorAll('canvas')];
        const root = h.element.getBoundingClientRect();
        const bounds = glyph?.canvas.getBoundingClientRect();
        const hostGlyphX =
          glyph && bounds
            ? bounds.x - root.x + (glyph.x * glyph.scale * bounds.width) / glyph.canvas.width
            : null;
        const first = document.createRange();
        first.setStart(span.firstChild!, 0);
        first.setEnd(span.firstChild!, 1);
        const hostExpectedX = Math.floor((first.getBoundingClientRect().left - root.x) * 2) / 2;
        output.push({
          variant,
          canvases: canvases.length,
          detached,
          text: h.element.textContent,
          retained: span.style.webkitTextFillColor !== 'transparent',
          yellow:
            variant !== 'highlight' ||
            getComputedStyle(span).backgroundColor === 'rgb(255, 255, 0)',
          clipped:
            variant !== 'clip' ||
            canvases.every(
              (c) =>
                c.parentElement!.style.overflowX === 'clip' &&
                c.parentElement!.style.overflowY === 'clip',
            ),
          frameX: frame.getBoundingClientRect().left - h.element.getBoundingClientRect().left,
          frameWidth: frame.getBoundingClientRect().width,
          hostGlyphX,
          hostExpectedX,
        });
        h.dispose();
        h.element.remove();
        if (document.fonts.size !== beforeFonts) throw Error(`Leaked fonts: ${variant}`);
      }
      return output;
    }, mode);
    for (const row of rows) {
      const painted = ['adjacent', 'clip', 'highlight', 'detached', 'translate', 'resize'].includes(
        row.variant,
      );
      expect(row.canvases, JSON.stringify(row)).toBe(painted ? 1 : 0);
      expect(row.retained, JSON.stringify(row)).toBe(!painted);
      expect(row.yellow && row.clipped, JSON.stringify(row)).toBe(true);
      expect(row.text, JSON.stringify(row)).toContain('AV');
      expect(row.detached, JSON.stringify(row)).toBe(row.variant === 'detached');
      if (row.variant === 'translate') expect(row.frameX).toBeGreaterThan(40);
      if (row.variant === 'resize') expect(row.frameWidth).toBe(350);
      if (row.variant === 'translate' || row.variant === 'resize') {
        expect(row.hostGlyphX, JSON.stringify(row)).not.toBeNull();
        expect(row.hostGlyphX!, JSON.stringify(row)).toBeCloseTo(row.hostExpectedX, 1);
      }
    }
  });
}

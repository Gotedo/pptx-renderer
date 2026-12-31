import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const zoom of [1, 1.5]) {
  test(`native body paint retains DOM geometry and visible ink at scale ${zoom}`, async ({
    page,
  }) => {
    await page.goto('/test/browser/blank.html');
    const result = await page.evaluate(async (zoom) => {
      const { paintNativeGlyphs } = await import('/src/renderer/NativeGlyphPaint.ts');
      const { recordNativeGlyphParagraph } = await import('/src/renderer/NativeGlyphState.ts');
      const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
      const font = new FontFace('Native Body Fixture', coverageFont());
      document.fonts.add(font);
      await font.load();
      const root = document.createElement('div');
      root.id = 'native-body-fixture';
      root.style.cssText = `position:absolute;left:13.35px;top:11.25px;width:600px;height:400px;transform:scale(${zoom});transform-origin:0 0`;
      const frame = document.createElement('div');
      frame.style.cssText =
        'position:absolute;left:20.37px;top:30.21px;width:360px;height:160px;display:flex;flex-direction:column;justify-content:flex-start;overflow:clip';
      const paragraph = document.createElement('div');
      paragraph.style.cssText = 'font:20pt "Native Body Fixture";line-height:32px';
      const run = document.createElement('span');
      run.style.fontSize = '20pt';
      run.style.color = '#002060';
      run.textContent = 'AV AV AV';
      paragraph.append(run);
      frame.append(paragraph);
      root.append(frame);
      document.body.append(root);
      const geometry = () => {
        const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT),
          output = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          for (let i = 0; i < node.textContent!.length; i++) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const rect = range.getBoundingClientRect();
            output.push([rect.x, rect.y, rect.width, rect.height]);
          }
        }
        return output;
      };
      const ctx = {
        nativeGlyphRuns: [],
        fontFaceMetrics: () => ({
          syntheticBold: false,
          lineMetrics: { unitsPerEm: 1000, ascent: 800, descent: 200 },
          hasGlyph: () => true,
        }),
      };
      recordNativeGlyphParagraph(
        paragraph,
        [{ element: run, bold: false, italic: false }],
        'Native Body Fixture',
        32,
        25.6,
        ctx,
      );
      const before = geometry(),
        overflow = [frame.scrollWidth, frame.scrollHeight],
        text = root.textContent;
      const painted = paintNativeGlyphs(root, 600, 400, ctx.nativeGlyphRuns);
      return {
        painted,
        before,
        after: geometry(),
        overflow,
        finalOverflow: [frame.scrollWidth, frame.scrollHeight],
        text,
        finalText: root.textContent,
        canvases: root.querySelectorAll('canvas').length,
        pointer: root.querySelector('canvas')?.style.pointerEvents,
        aria: root.querySelector('canvas')?.getAttribute('aria-hidden'),
      };
    }, zoom);
    expect(result.painted).toBe(1);
    expect(result.canvases).toBe(1);
    expect(result.finalOverflow).toEqual(result.overflow);
    expect(result.finalText).toBe(result.text);
    expect(result.aria).toBe('true');
    expect(result.pointer).toBe('none');
    for (let i = 0; i < result.before.length; i++)
      for (let j = 0; j < 4; j++) expect(result.after[i][j]).toBeCloseTo(result.before[i][j], 2);
    const png = PNG.sync.read(await page.locator('#native-body-fixture').screenshot());
    let ink = 0;
    for (let i = 0; i < png.data.length; i += 4)
      if (png.data[i] < 100 && png.data[i + 2] > png.data[i] + 30) ink++;
    expect(ink).toBeGreaterThan(50);
  });
}

test('unsupported body paint retains its DOM text and creates no bitmap', async ({ page }) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { paintNativeGlyphs } = await import('/src/renderer/NativeGlyphPaint.ts');
    const { recordNativeGlyphParagraph } = await import('/src/renderer/NativeGlyphState.ts');
    const output = [];
    for (const variant of [
      'underline',
      'outline',
      'shadow',
      'rotate',
      'group-scale',
      'justify',
      'missing',
      'synthetic',
      'synthetic-italic',
      'small',
      'ligature',
      'soft-hyphen',
      'joiner',
      'center',
      'bottom',
      'aborted',
      'detached',
      'leading',
      'nested',
    ]) {
      const root = document.createElement('div');
      root.style.cssText = 'position:relative;width:600px;height:400px';
      const frame = document.createElement('div');
      frame.style.cssText = 'display:flex;flex-direction:column;justify-content:flex-start';
      const p = document.createElement('div');
      p.style.cssText = 'font:20pt Arial;line-height:32px';
      const run = document.createElement('span');
      run.style.fontSize = '20pt';
      run.textContent = 'AV AV';
      if (variant === 'underline') run.style.textDecoration = 'underline';
      if (variant === 'outline') run.style.webkitTextStrokeWidth = '1px';
      if (variant === 'shadow') run.style.textShadow = '1px 1px black';
      if (variant === 'rotate') p.style.transform = 'rotate(10deg)';
      if (variant === 'group-scale') frame.style.transform = 'scale(2)';
      if (variant === 'justify') p.style.textAlign = 'justify';
      if (variant === 'small') run.style.fontSize = '12pt';
      if (variant === 'ligature') run.textContent = 'office';
      if (variant === 'soft-hyphen') run.textContent = 'A\u00adV';
      if (variant === 'joiner') run.textContent = 'A\u200dV';
      if (variant === 'synthetic-italic') run.style.fontStyle = 'italic';
      if (variant === 'center') frame.style.justifyContent = 'center';
      if (variant === 'bottom') frame.style.justifyContent = 'flex-end';
      p.append(run);
      frame.append(p);
      root.append(frame);
      if (variant !== 'detached') document.body.append(root);
      const ctx = {
        nativeGlyphRuns: [],
        fontFaceMetrics: () => ({
          syntheticBold: variant === 'synthetic',
          syntheticItalic: variant === 'synthetic-italic',
          lineMetrics: { unitsPerEm: 1000, ascent: 800, descent: 200 },
          hasGlyph: () => variant !== 'missing',
        }),
      };
      const first = document.createElement('span');
      if (variant === 'leading') p.prepend(first);
      if (variant === 'nested') {
        const child = document.createElement('span');
        child.style.fontFamily = 'serif';
        child.textContent = run.textContent;
        run.replaceChildren(child);
      }
      recordNativeGlyphParagraph(
        p,
        [
          ...(variant === 'leading' ? [{ element: first, bold: false, italic: false }] : []),
          { element: run, bold: false, italic: variant === 'synthetic-italic' },
        ],
        'Arial',
        32,
        25.6,
        ctx,
      );
      const abort = new AbortController();
      if (variant === 'aborted') abort.abort();
      const text = run.textContent,
        painted = paintNativeGlyphs(root, 600, 400, ctx.nativeGlyphRuns, abort.signal);
      output.push({
        variant,
        painted,
        canvases: root.querySelectorAll('canvas').length,
        unchanged: run.textContent === text && run.style.webkitTextFillColor !== 'transparent',
      });
      root.remove();
    }
    return output;
  });
  for (const row of rows) expect(row).toMatchObject({ painted: 0, canvases: 0, unchanged: true });
});

for (const mode of ['source', 'built']) {
  for (const variant of [
    'wrap',
    'nowrap',
    'soft',
    'paragraphs',
    'shrink',
    'group',
    'nested',
    'center',
    'point',
    'override',
    'underline',
    'missing',
    'detached',
    'cancel',
  ]) {
    test(`${mode} native body lifecycle: ${variant}`, async ({ page }) => {
      await page.goto('/test/browser/blank.html');
      const result = await page.evaluate(
        async ({ mode, variant }) => {
          const module =
            mode === 'source'
              ? await import('/src/renderer/SlideRenderer.ts')
              : await import('/dist/aiden0z-pptx-renderer.browser.es.js');
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const { coverageFont } = await import('/test/fixtures/fontCoverageFont.ts');
          const family = 'Native Slide Fixture';
          const p = presentation();
          p.width = 600;
          p.height = 400;
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
          const text = variant === 'missing' ? 'A missing V' : 'AV AV AV AV AV AV AV AV AV AV';
          const props = `<a:pPr>${variant === 'point' ? '<a:lnSpc><a:spcPts val="2400"/></a:lnSpc>' : variant === 'shrink' ? '<a:lnSpc><a:spcPct val="100000"/></a:lnSpc>' : ''}<a:buNone/><a:defRPr sz="2000"><a:latin typeface="${family}"/></a:defRPr></a:pPr>`;
          const run = `<a:r><a:rPr sz="2000"${variant === 'underline' ? ' u="sng"' : ''}><a:solidFill><a:srgbClr val="002060"/></a:solidFill><a:latin typeface="${family}"/></a:rPr><a:t>${text}</a:t></a:r>`;
          const paragraphs =
            `<a:p>${props}${run}${variant === 'soft' ? '<a:br/>' + run : ''}</a:p>` +
            (variant === 'paragraphs' ? `<a:p>${props}${run}</a:p>` : '');
          const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Native body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="2095500" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${variant === 'center' ? 'ctr' : 't'}" wrap="${variant === 'nowrap' ? 'none' : 'square'}" lIns="0" rIns="0" tIns="0" bIns="0" vertOverflow="clip" horzOverflow="clip">${variant === 'shrink' ? '<a:normAutofit fontScale="92500" lnSpcReduction="0"/>' : '<a:noAutofit/>'}</a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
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
          const handle = module.renderSlide(p, p.slides[0], {
            fontFaces: [
              {
                family,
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
          if (variant !== 'detached') document.body.append(handle.element);
          let originalText: Text | undefined;
          let originalParent: Element | undefined;
          if (variant === 'nested') {
            const span = [...handle.element.querySelectorAll('span')].find(
              (s) => s.textContent === text,
            )!;
            originalText = document.createTextNode('AV ');
            const nested = document.createElement('span');
            nested.textContent = text.slice(3);
            span.replaceChildren(originalText, nested);
            originalParent = span;
          }
          if (variant === 'cancel') handle.dispose();
          await handle.ready;
          const wasDetached = !handle.element.isConnected;
          if (variant === 'detached') document.body.append(handle.element);
          const frames = [...handle.element.querySelectorAll('canvas')];
          const textContent = handle.element.textContent;
          const box = handle.element.getBoundingClientRect();
          handle.element.style.transform = 'scale(1.5)';
          handle.element.style.transformOrigin = '0 0';
          const scaled = handle.element.getBoundingClientRect();
          const output = {
            canvases: frames.length,
            textRetained: textContent?.includes(text),
            wasDetached,
            scaleRatio: scaled.width / box.width,
            bitmapPixels: frames.reduce((n, c) => n + c.width * c.height, 0),
            pointerSafe: frames.every((c) => c.style.pointerEvents === 'none'),
            mediaErrors: [...handle.element.querySelectorAll('[data-error]')].length,
            domPreserved: !originalText || originalText.parentElement === originalParent,
          };
          handle.dispose();
          handle.dispose();
          handle.element.remove();
          return { ...output, remainingFonts: document.fonts.size - beforeFonts };
        },
        { mode, variant },
      );
      const skipped = ['center', 'point', 'override', 'underline', 'missing', 'cancel'].includes(
        variant,
      );
      expect(result.canvases).toBe(skipped ? 0 : variant === 'paragraphs' ? 2 : 1);
      expect(result.textRetained).toBe(true);
      expect(result.domPreserved).toBe(true);
      expect(result.pointerSafe).toBe(true);
      expect(result.scaleRatio).toBeCloseTo(1.5, 2);
      expect(result.remainingFonts).toBe(0);
      expect(result.bitmapPixels).toBeLessThan(2_000_000);
      expect(result.wasDetached).toBe(variant === 'detached');
    });
  }
}

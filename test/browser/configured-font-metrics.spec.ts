import { expect, test } from '@playwright/test';

test('configured line units govern wrapped/grouped/anchored text through every autofit mode', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const host = new FontFace('TallMetricHost', 'local(Arial)', {
      ascentOverride: '250%',
      descentOverride: '100%',
      lineGapOverride: '0%',
    });
    document.fonts.add(await host.load());
    document.body.style.fontFamily = 'TallMetricHost';
    const rows = [];
    try {
      for (const grouped of [false, true])
        for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
          for (const anchor of ['t', 'ctr', 'b'])
            for (const spacing of [0, 100, 130])
              for (const wrap of ['none', 'square']) {
                const p = presentation();
                const lineSpacing = spacing
                  ? `<a:lnSpc><a:spcPct val="${spacing * 1000}"/></a:lnSpc>`
                  : '';
                const paragraphs = [
                  'First metric instruction wraps through several words in the paragraph',
                  'Following label',
                ]
                  .map(
                    (text) =>
                      `<a:p><a:pPr>${lineSpacing}</a:pPr><a:r><a:rPr sz="1200"><a:latin typeface="MetricLineFace"/></a:rPr><a:t>${text}</a:t></a:r></a:p>`,
                  )
                  .join('');
                const fitProps =
                  fit === 'normAutofit' ? ' fontScale="80000" lnSpcReduction="10000"' : '';
                const shape = `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Font metrics"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3048000" cy="3048000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${anchor}" wrap="${wrap}" spcFirstLastPara="1" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}${fitProps}/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
                p.slides[0].nodes = [
                  grouped
                    ? parseGroupNode(
                        parseXml(
                          `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4572000" cy="4572000"/><a:chOff x="0" y="0"/><a:chExt cx="3048000" cy="3048000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                        ),
                      )
                    : parseShapeNode(parseXml(shape)),
                ];
                const h = renderSlide(p, p.slides[0], {
                  pdfjs: false,
                  fontFaces: [
                    {
                      family: 'MetricLineFace',
                      source: 'local(Arial)',
                      descriptors: {
                        ascentOverride: '102.5%',
                        descentOverride: '17.5%',
                        lineGapOverride: '0%',
                      },
                    },
                  ],
                });
                document.body.appendChild(h.element);
                await h.ready;
                await new Promise<void>((resolve) =>
                  requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
                );
                const samples = [...h.element.querySelectorAll('span')].map((span) => {
                  const paragraph = span.parentElement!;
                  const style = getComputedStyle(paragraph);
                  const rect = paragraph.getBoundingClientRect();
                  const scale = rect.width / parseFloat(style.width);
                  return {
                    family: style.fontFamily,
                    fontSize: parseFloat(style.fontSize),
                    lineHeight: parseFloat(style.lineHeight),
                    lines: rect.height / (parseFloat(style.lineHeight) * scale),
                  };
                });
                rows.push({ grouped, fit, anchor, spacing, wrap, samples });
                h.dispose();
                h.element.remove();
              }
    } finally {
      document.fonts.delete(host);
    }
    return rows;
  });
  for (const row of rows) {
    const unit = 1.2 * ((row.spacing || 100) / 100 - (row.fit === 'normAutofit' ? 0.1 : 0));
    for (const sample of row.samples) {
      expect(sample.family, JSON.stringify(row)).toContain('MetricLineFace');
      expect(sample.lineHeight / sample.fontSize, JSON.stringify(row)).toBeCloseTo(unit, 3);
      expect(sample.lines, JSON.stringify(row)).toBeCloseTo(Math.round(sample.lines), 2);
    }
  }
});

test('unconfigured, partial, failed and absolute font paths retain their existing spacing', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const rows = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const rows = [];
    for (const variant of ['plain', 'partial', 'failed', 'absolute']) {
      const p = presentation();
      const space = variant === 'absolute' ? '<a:spcPts val="2000"/>' : '<a:spcPct val="130000"/>';
      p.slides[0].nodes = [
        parseShapeNode(
          parseXml(
            `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Inverse metric cases"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3048000" cy="2286000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr><a:lnSpc>${space}</a:lnSpc></a:pPr><a:r><a:rPr sz="1200"><a:latin typeface="InverseMetricFace"/></a:rPr><a:t>Inverse spacing</a:t></a:r></a:p></p:txBody></p:sp>`,
          ),
        ),
      ];
      const descriptors: FontFaceDescriptors =
        variant === 'plain'
          ? {}
          : variant === 'partial'
            ? { ascentOverride: '100%' }
            : { ascentOverride: '100%', descentOverride: '20%', lineGapOverride: '0%' };
      const h = renderSlide(p, p.slides[0], {
        pdfjs: false,
        fontFaces: [
          {
            family: 'InverseMetricFace',
            source:
              variant === 'failed' ? 'local("FontThatDoesNotExistMetricTest")' : 'local(Arial)',
            descriptors,
          },
        ],
      });
      document.body.appendChild(h.element);
      await h.ready;
      const paragraph = h.element.querySelector('span')!.parentElement!;
      rows.push({
        variant,
        lineHeight: paragraph.style.lineHeight,
        family: paragraph.style.fontFamily,
      });
      h.dispose();
      h.element.remove();
    }
    return rows;
  });
  for (const row of rows) {
    expect(row.lineHeight, row.variant).toBe(row.variant === 'absolute' ? '20pt' : '1.547');
    expect(row.family, row.variant).toBe('');
  }
});

test('font settlement after disposal cannot mutate a detached metric paragraph', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const result = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const OriginalFace = FontFace;
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    window.FontFace = class extends OriginalFace {
      override load() {
        return gate.then(() => super.load());
      }
    };
    try {
      const p = presentation();
      p.slides[0].nodes = [
        parseShapeNode(
          parseXml(
            '<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Disposed font metrics"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="130000"/></a:lnSpc></a:pPr><a:r><a:rPr sz="1200"><a:latin typeface="DelayedMetricFace"/></a:rPr><a:t>Delayed metrics</a:t></a:r></a:p></p:txBody></p:sp>',
          ),
        ),
      ];
      const h = renderSlide(p, p.slides[0], {
        pdfjs: false,
        fontFaces: [
          {
            family: 'DelayedMetricFace',
            source: 'local(Arial)',
            descriptors: { ascentOverride: '100%', descentOverride: '20%', lineGapOverride: '0%' },
          },
        ],
      });
      const paragraph = h.element.querySelector('span')!.parentElement!;
      const before = paragraph.getAttribute('style');
      h.dispose();
      unblock();
      await h.ready;
      return { before, after: paragraph.getAttribute('style'), faces: document.fonts.size };
    } finally {
      window.FontFace = OriginalFace;
    }
  });
  expect(result.before).toBe(result.after);
  expect(result.faces).toBe(0);
});

test('metric paragraph styles preserve plain runs, bullet styles and table font overrides', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const result = await page.evaluate(async () => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
    const { parseTableNode } = await import('/src/model/nodes/TableNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const p = presentation();
    const inherited =
      '<a:lstStyle><a:lvl1pPr><a:defRPr sz="1200" b="0" i="0"><a:latin typeface="StyledMetricFace"/></a:defRPr></a:lvl1pPr></a:lstStyle>';
    const textBody = `<p:txBody><a:bodyPr><a:noAutofit/></a:bodyPr>${inherited}<a:p><a:pPr algn="ctr" marL="171450" indent="-171450"><a:lnSpc><a:spcPct val="130000"/></a:lnSpc><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr><a:r><a:rPr b="1" i="1"/><a:t>Bold italic</a:t></a:r><a:r><a:t>Plain inherited</a:t></a:r><a:r><a:rPr b="0" i="0"/><a:t>Plain explicit</a:t></a:r></a:p></p:txBody>`;
    p.slides[0].nodes = [
      parseShapeNode(
        parseXml(
          `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Styled metrics"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6096000" cy="1524000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>${textBody}</p:sp>`,
        ),
      ),
    ];
    p.tableStyles = parseXml(
      '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:tblStyle styleId="metric"><a:wholeTbl><a:tcTxStyle><a:font><a:latin typeface="StyledMetricFace"/></a:font></a:tcTxStyle></a:wholeTbl></a:tblStyle></a:tblStyleLst>',
    );
    const cells = ['', '<a:latin typeface="Arial"/>']
      .map(
        (font) =>
          `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:lnSpc><a:spcPct val="130000"/></a:lnSpc><a:defRPr sz="1200"/></a:pPr><a:r><a:rPr>${font}</a:rPr><a:t>Table override</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>`,
      )
      .join('');
    p.slides[0].nodes.push(
      parseTableNode(
        parseXml(
          `<p:graphicFrame xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvGraphicFramePr><p:cNvPr id="2" name="Metric table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="2286000"/><a:ext cx="6096000" cy="914400"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tblPr><a:tableStyleId>metric</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="3048000"/><a:gridCol w="3048000"/></a:tblGrid><a:tr h="914400">${cells}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
        ),
      ),
    );
    const h = renderSlide(p, p.slides[0], {
      pdfjs: false,
      fontFaces: [
        {
          family: 'StyledMetricFace',
          source: 'local(Arial)',
          descriptors: { ascentOverride: '100%', descentOverride: '20%', lineGapOverride: '0%' },
        },
      ],
    });
    document.body.appendChild(h.element);
    await h.ready;
    const runs = [...h.element.querySelectorAll('span')]
      .filter(
        (span) =>
          span.textContent?.includes('Plain') ||
          span.textContent === 'Bold italic' ||
          span.querySelector('svg text'),
      )
      .map((span) => {
        const style = getComputedStyle(span);
        return { text: span.textContent, weight: style.fontWeight, style: style.fontStyle };
      });
    const table = [...h.element.querySelectorAll('td')].map((td) => {
      const span = td.querySelector('span')!;
      return {
        family: getComputedStyle(span).fontFamily,
        paragraphFamily: span.parentElement!.style.fontFamily,
        lineHeight: span.parentElement!.style.lineHeight,
      };
    });
    h.dispose();
    h.element.remove();
    return { runs, table };
  });
  for (const run of result.runs) {
    expect(run.weight, run.text ?? '').toBe(run.text === 'Bold italic' ? '700' : '400');
    expect(run.style, run.text ?? '').toBe(run.text === 'Bold italic' ? 'italic' : 'normal');
  }
  expect(result.table[0].paragraphFamily).toContain('StyledMetricFace');
  expect(result.table[0].lineHeight).toBe('1.56');
  expect(result.table[1].family).toContain('Arial');
  expect(result.table[1].paragraphFamily).toBe('');
  expect(result.table[1].lineHeight).toBe('1.547');
});

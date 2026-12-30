import { expect, test, type Page } from '@playwright/test';

interface Settings {
  grouped: boolean;
  fit: string;
  wrap: string;
  clip: boolean;
  circle: boolean;
  centered?: boolean;
  singleSpacing?: boolean;
  pointSpacing?: number;
  blankSize?: number;
  anchor?: string;
  linePercent?: number;
  bulletChar?: string;
  bulletFamily?: string;
  highlight?: string;
}

async function inspect(page: Page, settings: Settings) {
  await page.goto('/test/browser/blank.html');
  return page.evaluate(
    async ({
      grouped,
      fit,
      wrap,
      clip,
      circle,
      centered,
      singleSpacing,
      pointSpacing,
      blankSize,
      anchor,
      linePercent,
      bulletChar,
      bulletFamily,
      highlight,
    }) => {
      const { parseXml } = await import('/src/parser/XmlParser.ts');
      const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
      const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
      const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
      const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
      const { legacyKerningFont } = await import('/test/fixtures/legacyKerningFont.ts');
      const ns =
        'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
      const paragraphs = Array.from(
        { length: 3 },
        (_, i) =>
          `<a:p><a:pPr algn="${centered ? 'ctr' : 'l'}" marL="285750" indent="-285750">${singleSpacing || linePercent !== undefined ? `<a:lnSpc><a:spcPct val="${linePercent ?? 100000}"/></a:lnSpc>` : ''}<a:spcBef><a:spcPts val="${pointSpacing ?? 300}"/></a:spcBef><a:spcAft><a:spcPts val="${pointSpacing ?? 300}"/></a:spcAft>${circle ? `<a:buSzPct val="${centered ? 200000 : 100000}"/><a:buFont typeface="${bulletFamily ?? (centered ? 'monospace' : 'Arial')}"/><a:buChar char="${bulletChar ?? '•'}"/>` : '<a:buNone/>'}<a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:r><a:rPr b="1"/><a:t>AgQp </a:t></a:r><a:r><a:rPr b="0">${highlight ? `<a:highlight><a:srgbClr val="${highlight}"/></a:highlight>` : ''}</a:rPr><a:t>regular words that wrap in this narrow box ${i}</a:t></a:r>${i === 1 ? '<a:br/><a:r><a:rPr b="0"/><a:t>Soft AgQp</a:t></a:r>' : ''}</a:p>`,
      ).join(
        blankSize
          ? `<a:p><a:pPr><a:spcBef><a:spcPts val="300"/></a:spcBef><a:spcAft><a:spcPts val="300"/></a:spcAft><a:buNone/><a:defRPr sz="2000"><a:latin typeface="Arial"/></a:defRPr></a:pPr><a:endParaRPr sz="${blankSize * 100}" b="0"><a:latin typeface="Arial"/></a:endParaRPr></a:p>`
          : '',
      );
      const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="Default body text"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="1905000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody><a:bodyPr anchor="${anchor ?? 't'}" wrap="${wrap}" spcFirstLastPara="1" horzOverflow="${clip ? 'clip' : 'overflow'}" vertOverflow="${clip ? 'clip' : 'overflow'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${fit}/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`;
      const p = presentation();
      p.width = 1200;
      p.height = 800;
      p.slides[0].nodes = grouped
        ? [
            parseGroupNode(
              parseXml(
                `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="190500" y="190500"/><a:ext cx="7620000" cy="5715000"/><a:chOff x="0" y="0"/><a:chExt cx="3810000" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
              ),
            ),
          ]
        : [parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'))];
      document.body.style.fontFamily = 'monospace';
      const h = renderSlide(p, p.slides[0], {
        fontFaces: [
          {
            family: 'Tall UI Fixture',
            source: legacyKerningFont(),
            descriptors: { ascentOverride: '180%', descentOverride: '40%', lineGapOverride: '0%' },
          },
        ],
      });
      document.body.append(h.element);
      await h.ready;
      const settle = () =>
        new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await settle();
      const spans = [...h.element.querySelectorAll('span')].filter(
        (s) => s.textContent === 'AgQp ',
      );
      const measure = () =>
        spans.map((s) => {
          const r = s.getBoundingClientRect(),
            para = s.parentElement!,
            pr = para.getBoundingClientRect();
          const scale = pr.height / parseFloat(getComputedStyle(para).height);
          const probe = document.createElement('span');
          probe.style.cssText =
            'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline';
          s.prepend(probe);
          const physicalBaseline = probe.getBoundingClientRect().top;
          probe.remove();
          const svgText = para.querySelector('svg text') as SVGTextElement | null;
          const markerBaseline = svgText
            ? new DOMPoint(0, 0).matrixTransform(svgText.getScreenCTM()!).y
            : null;
          const canvas = document.createElement('canvas').getContext('2d')!;
          const css = getComputedStyle(s);
          canvas.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
          const metrics = canvas.measureText('AgQp');
          return {
            fontAscent: metrics.fontBoundingBoxAscent,
            fontDescent: metrics.fontBoundingBoxDescent,
            x: r.x,
            y: r.y,
            width: r.width,
            height: r.height,
            line: getComputedStyle(para).lineHeight,
            family: getComputedStyle(para).fontFamily,
            marginTop: para.style.marginTop,
            marginBottom: para.style.marginBottom,
            baseline: (physicalBaseline - pr.top) / scale,
            markerBaselineDelta:
              markerBaseline === null ? null : (markerBaseline - physicalBaseline) / scale,
            regularWeight: getComputedStyle(s.nextElementSibling!).fontWeight,
            markerWeight: circle ? getComputedStyle(para.firstElementChild!).fontWeight : null,
          };
        });
      const measureEmpty = () => {
        const para = spans[0].parentElement!;
        const scale = para.getBoundingClientRect().width / parseFloat(getComputedStyle(para).width);
        return [...para.parentElement!.children]
          .filter((p) => !p.textContent && p.querySelector('br'))
          .map((p) => p.getBoundingClientRect().height / scale);
      };
      const normal = measure();
      const emptyNormal = measureEmpty();
      document.body.style.fontFamily = 'Tall UI Fixture';
      await settle();
      const tall = measure();
      const emptyTall = measureEmpty();
      const probes = document.querySelectorAll(
        'span[aria-hidden="true"][style*="-100000px"]',
      ).length;
      h.dispose();
      h.element.remove();
      return { normal, tall, probes, emptyNormal, emptyTall };
    },
    settings,
  );
}

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        for (const circle of [false, true])
          test(`default body: group=${grouped}, fit=${fit}, wrap=${wrap}, clip=${clip}, circle=${circle}`, async ({
            page,
          }) => {
            const r = await inspect(page, { grouped, fit, wrap, clip, circle });
            expect(r.normal).toHaveLength(3);
            expect(r.tall).toEqual(r.normal);
            for (const p of r.normal) {
              expect(p.family).toContain('Arial');
              expect(parseFloat(p.line)).toBeCloseTo(32, 1);
              expect(p.baseline).toBeCloseTo(25.6, 1);
              expect(p.regularWeight).toBe('400');
              if (circle) expect(p.markerWeight).toBe('400');
            }
            expect(r.probes).toBe(0);
          });

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    test(`centered default circle baseline: group=${grouped}, fit=${fit}`, async ({ page }) => {
      const r = await inspect(page, {
        grouped,
        fit,
        wrap: 'square',
        clip: false,
        circle: true,
        centered: true,
      });
      expect(r.tall).toEqual(r.normal);
      for (const p of r.normal) {
        expect(p.baseline).toBeCloseTo(25.6, 1);
        expect(p.markerBaselineDelta).toBeCloseTo(0, 3);
        expect(p.markerWeight).toBe('400');
      }
    });

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        for (const circle of [false, true])
          test(`100% body with fractional point margins: group=${grouped}, fit=${fit}, wrap=${wrap}, clip=${clip}, circle=${circle}`, async ({
            page,
          }) => {
            const r = await inspect(page, {
              grouped,
              fit,
              wrap,
              clip,
              circle,
              singleSpacing: true,
              pointSpacing: 750,
            });
            expect(r.normal).toHaveLength(3);
            expect(r.tall).toEqual(r.normal);
            for (const p of r.normal) {
              expect(parseFloat(p.line)).toBeCloseTo(32, 1);
              expect(p.baseline).toBeCloseTo(25.6, 1);
              expect(p.marginTop).toBe('8pt');
              expect(p.marginBottom).toBe('8pt');
              expect(p.regularWeight).toBe('400');
              if (circle) expect(p.markerWeight).toBe('400');
            }
            expect(r.probes).toBe(0);
          });

for (const grouped of [false, true])
  for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit', 'normAutofit lnSpcReduction="10000"'])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        for (const blankSize of [12, 20])
          test(`empty cells: group=${grouped}, fit=${fit}, wrap=${wrap}, clip=${clip}, blank=${blankSize}`, async ({
            page,
          }) => {
            const reduced = fit.includes('lnSpcReduction');
            const r = await inspect(page, {
              grouped,
              fit,
              wrap,
              clip,
              circle: true,
              blankSize,
              anchor: clip ? 'b' : wrap === 'square' ? 'ctr' : 't',
            });
            expect(r.tall).toEqual(r.normal);
            expect(r.emptyTall).toEqual(r.emptyNormal);
            expect(r.emptyNormal).toHaveLength(2);
            for (const height of r.emptyNormal)
              expect(height).toBeCloseTo(((blankSize * 4) / 3) * 1.2 * (reduced ? 0.9 : 1), 1);
            for (const p of r.normal) {
              expect(parseFloat(p.line)).toBeCloseTo(reduced ? 28.8 : 32, 1);
              expect(p.baseline).toBeCloseTo(reduced ? 22.4 : 25.6, 1);
              expect(p.regularWeight).toBe('400');
              expect(p.markerWeight).toBe('400');
            }
            expect(r.probes).toBe(0);
          });

for (const grouped of [false, true])
  for (const scale of [55000, 92500])
    for (const wrap of ['square', 'none'])
      for (const clip of [false, true])
        for (const marker of ['none', 'circle', 'arrow'])
          for (const anchor of ['t', 'ctr', 'b'])
            test(`shrinking body: group=${grouped}, scale=${scale}, wrap=${wrap}, clip=${clip}, marker=${marker}, anchor=${anchor}`, async ({
              page,
            }) => {
              const r = await inspect(page, {
                grouped,
                fit: `normAutofit fontScale="${scale}" lnSpcReduction="20000"`,
                wrap,
                clip,
                circle: marker !== 'none',
                bulletChar: marker === 'arrow' ? 'Ø' : '•',
                bulletFamily: marker === 'arrow' ? 'Wingdings' : 'Arial',
                linePercent: 107000,
                blankSize: 22,
                anchor,
              });
              const points = Math.round((20 * scale) / 100000),
                base = ((points * 4) / 3) * 1.2,
                line = base * 0.87;
              expect(r.normal).toHaveLength(3);
              expect(r.tall).toEqual(r.normal);
              for (const p of r.normal) {
                expect(parseFloat(p.line)).toBeCloseTo(line, 1);
                expect(p.family).toContain('Arial');
                expect(p.regularWeight).toBe('400');
                expect(p.baseline).toBeCloseTo(
                  base * Math.min(0.8, p.fontAscent / (p.fontAscent + p.fontDescent)) -
                    (base - line),
                  1,
                );
                if (marker !== 'none') expect(p.markerWeight).toBe('400');
              }
              for (const height of r.emptyNormal)
                expect(height).toBeCloseTo(
                  ((Math.round((22 * scale) / 100000) * 4) / 3) * 1.2 * 0.8,
                  1,
                );
              expect(r.emptyTall).toEqual(r.emptyNormal);
              expect(r.probes).toBe(0);
            });

for (const grouped of [false, true])
  for (const scale of [55000, 92500])
    for (const highlight of ['FFFF00', 'FFFFFF'])
      for (const wrap of ['square', 'none'])
        test(`highlighted shrinking body: group=${grouped}, scale=${scale}, highlight=${highlight}, wrap=${wrap}`, async ({
          page,
        }) => {
          const r = await inspect(page, {
            grouped,
            fit: `normAutofit fontScale="${scale}" lnSpcReduction="20000"`,
            wrap,
            clip: true,
            circle: true,
            linePercent: 110000,
            highlight,
            anchor: grouped ? 'ctr' : 'b',
          });
          const points = Math.round((20 * scale) / 100000);
          const base = ((points * 4) / 3) * 1.2;
          const line = base * 0.9;
          expect(r.tall).toEqual(r.normal);
          for (const p of r.normal) {
            expect(parseFloat(p.line)).toBeCloseTo(line, 1);
            expect(p.baseline).toBeCloseTo(
              base * Math.min(0.8, p.fontAscent / (p.fontAscent + p.fontDescent)) - (base - line),
              1,
            );
            expect(p.regularWeight).toBe('400');
            expect(p.markerWeight).toBe('400');
          }
          expect(r.probes).toBe(0);
        });

import { expect, test } from '@playwright/test';
import type { FontFaceConfig } from '../../src/renderer/ConfiguredFontLoader';

for (const built of [false, true])
  for (const music of [false, true])
    test(`supplied glyph fallback survives closing punctuation: built=${built}, music=${music}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      const rows = await page.evaluate(
        async ({ built, music }) => {
          const { renderSlide } = await import(
            built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
          );
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { parseTableNode } = await import('/src/model/nodes/TableNode.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const { coverageFont, coverageCmap, coverageFormat12 } =
            await import('/test/fixtures/fontCoverageFont.ts');
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
          const cp = music ? 0x1d10b : 0x215b,
            symbol = String.fromCodePoint(cp),
            family = music ? 'Sans Serif Collection' : 'Cambria Math';
          const face = (covers: boolean) =>
            coverageFont(
              coverageCmap([
                {
                  platform: 3,
                  encoding: 10,
                  data: coverageFormat12([
                    [32, 32, 3],
                    [40, 40, 1],
                    [41, 41, 2],
                    [65, 65, 1],
                    [86, 86, 2],
                    ...(covers ? [[cp, cp, 1]] : []),
                  ]),
                },
              ]),
            );
          const rows = [];
          for (const primaryCovers of [false, true])
            for (const provided of [false, true, 'failed'] as const)
              for (const hanging of [false, true])
                for (const variant of [
                  'ordinary',
                  'table',
                  'group',
                  'wrapped',
                  'shrink',
                  'nowrap',
                  'orphan',
                ]) {
                  const p = presentation();
                  p.width = 600;
                  p.height = 400;
                  const width = variant === 'wrapped' ? 62 : 280;
                  const body = `<a:txBody><a:bodyPr wrap="${variant === 'nowrap' ? 'none' : 'square'}" lIns="0" rIns="0" tIns="0" bIns="0"><a:${variant === 'shrink' ? 'normAutofit fontScale="90000"' : 'noAutofit'}/></a:bodyPr><a:lstStyle/><a:p><a:pPr hangingPunct="${hanging ? 1 : 0}" fontAlgn="base"><a:buNone/></a:pPr><a:r><a:rPr sz="2400"><a:latin typeface="Glyph Primary"/></a:rPr><a:t>A (${symbol})</a:t></a:r></a:p></a:txBody>`;
                  const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="glyph"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width * 9525}" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr>${body.replaceAll('a:txBody', 'p:txBody')}</p:sp>`;
                  const table = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="1" name="glyph"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="2667000" cy="2857500"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="2667000"/></a:tblGrid><a:tr h="2857500"><a:tc>${body}<a:tcPr marL="0" marR="0" marT="0" marB="0"/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
                  p.slides[0].nodes = [
                    variant === 'group'
                      ? parseGroupNode(
                          parseXml(
                            `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="3810000"/><a:chOff x="0" y="0"/><a:chExt cx="5715000" cy="3810000"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                          ),
                        )
                      : variant === 'table'
                        ? parseTableNode(
                            parseXml(`<p:spTree ${ns}>${table}</p:spTree>`).child('graphicFrame'),
                          )
                        : parseShapeNode(
                            parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp'),
                          ),
                  ];
                  const fontFaces: FontFaceConfig[] = [
                    { family: 'Glyph Primary', source: face(primaryCovers) },
                  ];
                  if (provided)
                    fontFaces.push({
                      family,
                      source: provided === true ? face(true) : new Uint8Array(12),
                      descriptors: { ascentOverride: '200%', descentOverride: '100%' },
                    });
                  let handle = renderSlide(p, p.slides[0], { fontFaces });
                  document.body.append(handle.element);
                  await handle.ready;
                  if (variant === 'orphan') {
                    const probe = [...handle.element.querySelectorAll<HTMLElement>('span')].find(
                      (s) => s.textContent === `A (${symbol})`,
                    )!;
                    const boundsAt = (start: number, end: number) => {
                      const walker = document.createTreeWalker(probe, NodeFilter.SHOW_TEXT);
                      const range = document.createRange();
                      let offset = 0,
                        started = false;
                      while (walker.nextNode()) {
                        const node = walker.currentNode as Text;
                        if (!started && start <= offset + node.length) {
                          range.setStart(node, start - offset);
                          started = true;
                        }
                        if (started && end <= offset + node.length) {
                          range.setEnd(node, end - offset);
                          return range.getBoundingClientRect();
                        }
                        offset += node.length;
                      }
                      throw Error('Missing probe text');
                    };
                    const end = probe.textContent!.length;
                    const prefix = boundsAt(0, end - 1),
                      closing = boundsAt(end - 1, end);
                    p.slides[0].nodes[0].size.w =
                      prefix.right - probe.getBoundingClientRect().left + closing.width * 0.25;
                    handle.dispose();
                    handle.element.remove();
                    handle = renderSlide(p, p.slides[0], { fontFaces });
                    const paragraph = [
                      ...handle.element.querySelectorAll<HTMLElement>('span'),
                    ].find((s) => s.textContent === `A (${symbol})`)!.parentElement!;
                    paragraph.style.wordBreak = 'break-all';
                    paragraph.style.lineBreak = 'anywhere';
                    document.body.append(handle.element);
                    await handle.ready;
                  }
                  const parent = [...handle.element.querySelectorAll<HTMLElement>('span')].find(
                    (s) => s.textContent === `A (${symbol})`,
                  )!;
                  const fallback = parent.querySelector<HTMLElement>(
                    music ? '[data-pptx-music-fallback]' : '[data-pptx-fraction-fallback]',
                  );
                  const paragraph = parent.parentElement!;
                  const height = paragraph.getBoundingClientRect().height;
                  const result = {
                    primaryCovers,
                    provided,
                    hanging,
                    variant,
                    text: parent.textContent,
                    fallback: fallback
                      ? {
                          text: fallback.textContent,
                          family: getComputedStyle(fallback).fontFamily,
                          line: getComputedStyle(fallback).lineHeight,
                        }
                      : null,
                    hasCluster: !!parent.querySelector('[data-pptx-hanging-punctuation-cluster]'),
                    height,
                    width: p.slides[0].nodes[0].size.w,
                    paragraphWidth: paragraph.getBoundingClientRect().width,
                    whiteSpace: getComputedStyle(parent).whiteSpace,
                    lineBreak: getComputedStyle(paragraph).lineBreak,
                    wordBreak: getComputedStyle(paragraph).wordBreak,
                  };
                  parent.textContent = 'A (A)';
                  rows.push({
                    ...result,
                    referenceHeight: paragraph.getBoundingClientRect().height,
                  });
                  handle.dispose();
                  handle.element.remove();
                }
          return rows;
        },
        { built, music },
      );
      for (const row of rows) {
        expect(row.text, JSON.stringify(row)).toBe(`A (${music ? '𝄋' : '⅛'})`);
        if (!row.primaryCovers && row.provided === true) {
          expect(row.fallback, JSON.stringify(row)).not.toBeNull();
          expect(row.fallback!.text).toBe(music ? '𝄋' : '⅛');
          expect(row.fallback!.line).toBe('0px');
          if (row.variant !== 'orphan')
            expect(row.height, JSON.stringify(row)).toBe(row.referenceHeight);
          if (row.variant === 'orphan')
            expect(row.hasCluster, JSON.stringify(row)).toBe(row.hanging);
          else if (row.variant !== 'wrapped')
            expect(row.hasCluster, JSON.stringify(row)).toBe(false);
        } else expect(row.fallback, JSON.stringify(row)).toBeNull();
      }
    });

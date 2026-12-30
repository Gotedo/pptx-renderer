import { expect, test } from '@playwright/test';

for (const built of [false, true])
  for (const grouped of [false, true]) {
    test(`repeated spaces wrap without indenting the next word: built=${built}, grouped=${grouped}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      const rows = await page.evaluate(
        async ({ built, grouped }) => {
          const { renderSlide } = await import(
            built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
          );
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
          const rows = [];
          for (const wrap of ['square', 'none'])
            for (const fit of ['noAutofit', 'spAutoFit', 'normAutofit'])
              for (const alignment of ['l', 'ctr', 'r'])
                for (const spaces of [2, 6]) {
                  const text = `ALPHA${' '.repeat(spaces)}OMEGA `;
                  const body = `<a:bodyPr wrap="${wrap}" anchor="ctr" lIns="0" rIns="0" tIns="0" bIns="0" horzOverflow="clip"><a:${fit}${fit === 'normAutofit' ? ' fontScale="90000"' : ''}/></a:bodyPr>`;
                  const run = `<a:r><a:rPr sz="2400"><a:latin typeface="Arial"/></a:rPr><a:t>${text}</a:t></a:r>`;
                  const shape = `<p:sp><p:nvSpPr><p:cNvPr id="1" name="space control"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1333500" cy="2857500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr><p:txBody>${body}<a:lstStyle/><a:p><a:pPr algn="${alignment}"><a:buNone/></a:pPr>${run}</a:p></p:txBody></p:sp>`;
                  const p = presentation();
                  p.width = 600;
                  p.height = 500;
                  p.slides[0].nodes = [
                    grouped
                      ? parseGroupNode(
                          parseXml(
                            `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="95250" y="95250"/><a:ext cx="2000250" cy="4286250"/><a:chOff x="0" y="0"/><a:chExt cx="1333500" cy="2857500"/></a:xfrm></p:grpSpPr>${shape}</p:grpSp>`,
                          ),
                        )
                      : parseShapeNode(parseXml(`<p:spTree ${ns}>${shape}</p:spTree>`).child('sp')),
                  ];
                  const handle = renderSlide(p, p.slides[0]);
                  document.body.style.whiteSpace = 'nowrap';
                  document.body.append(handle.element);
                  await handle.ready;
                  const span = [...handle.element.querySelectorAll('span')].find((s) =>
                    s.textContent?.startsWith('ALPHA'),
                  )!;
                  const para = span.parentElement!;
                  const rect = (start: number, length: number) => {
                    const walker = document.createTreeWalker(span, NodeFilter.SHOW_TEXT);
                    let offset = 0;
                    while (walker.nextNode()) {
                      const node = walker.currentNode as Text;
                      if (start < offset + node.length) {
                        const range = document.createRange();
                        range.setStart(node, start - offset);
                        range.setEnd(node, start - offset + length);
                        const r = range.getBoundingClientRect();
                        return { x: r.x, y: r.y, width: r.width };
                      }
                      offset += node.length;
                    }
                    throw Error('Missing word');
                  };
                  const first = rect(0, 5),
                    last = rect(5 + spaces, 5),
                    box = para.getBoundingClientRect();
                  rows.push({
                    wrap,
                    fit,
                    alignment,
                    spaces,
                    text: span.textContent,
                    first,
                    last,
                    box: { x: box.x, width: box.width },
                    overflow: handle.element.scrollWidth > handle.element.clientWidth,
                  });
                  handle.dispose();
                  handle.element.remove();
                }
          return rows;
        },
        { built, grouped },
      );
      for (const row of rows) {
        if (row.wrap === 'none') expect(row.last.y, JSON.stringify(row)).toBe(row.first.y);
        else {
          expect(row.last.y, JSON.stringify(row)).toBeGreaterThan(row.first.y);
          const expected =
            row.box.x +
            (row.alignment === 'ctr'
              ? (row.box.width - row.last.width) / 2
              : row.alignment === 'r'
                ? row.box.width - row.last.width
                : 0);
          expect(Math.abs(row.last.x - expected), JSON.stringify(row)).toBeLessThan(0.1);
        }
        expect(row.text).toBe(`ALPHA${' '.repeat(row.spaces)}OMEGA `);
        expect(row.overflow, JSON.stringify(row)).toBe(false);
      }
    });
  }

import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const grouped of [false, true])
  for (const beforeMount of [false, true])
    for (const merged of [false, true])
      test(`table row growth and border pixels: group=${grouped}, readyBeforeMount=${beforeMount}, merged=${merged}`, async ({
        page,
      }) => {
        await page.goto('/test/browser/blank.html');
        const result = await page.evaluate(
          async ({ grouped, beforeMount, merged }) => {
            const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
            const { tableGrid, tableGridXml } = await import('/test/fixtures/table-grid.ts');
            const { parseXml } = await import('/src/parser/XmlParser.ts');
            const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
            const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
            const p = presentation();
            p.width = p.height = 600;
            p.slides[0].nodes = grouped
              ? [
                  parseGroupNode(
                    parseXml(
                      `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5715000" cy="5715000"/><a:chOff x="0" y="0"/><a:chExt cx="2857500" cy="2857500"/></a:xfrm></p:grpSpPr>${tableGridXml({ merged })}</p:grpSp>`,
                    ),
                  ),
                ]
              : [tableGrid({ merged })];
            const handle = renderSlide(p, p.slides[0]);
            handle.element.id = 'table-grid';
            document.body.style.margin = '0';
            if (!beforeMount) document.body.append(handle.element);
            await handle.ready;
            const connected = handle.element.isConnected;
            if (beforeMount) document.body.append(handle.element);
            const table = handle.element.querySelector('table')!,
              svg = handle.element.querySelector('svg[data-pptx-table-borders]')!;
            const result = {
              connected,
              heights: [...table.rows].map((r) => parseFloat(getComputedStyle(r).height)),
              svgHeight: parseFloat(svg.getAttribute('height')!),
              paths: [...svg.querySelectorAll('path')].map((p) => p.getAttribute('d')),
              borderWidths: [...table.querySelectorAll('td')].map(
                (c) => getComputedStyle(c).borderTopWidth,
              ),
              paragraphFont: getComputedStyle(table.querySelector('td div')!).fontFamily,
            };
            (window as any).__tableGridHandle = handle;
            return result;
          },
          { grouped, beforeMount, merged },
        );
        expect(result.connected).toBe(!beforeMount);
        expect(result.heights[0]).toBeCloseTo(32, 1);
        expect(result.heights[1]).toBeCloseTo(grouped ? 200 : 100, 1);
        expect(result.svgHeight).toBeCloseTo(grouped ? 232 : 132, 1);
        expect(result.borderWidths.every((w) => w === '0px')).toBe(true);
        expect(result.paragraphFont).toBe('Arial');
        if (merged)
          expect(result.paths).toContain(`M${grouped ? 200 : 100},32 V${grouped ? 232 : 132}`);
        const png = PNG.sync.read(await page.locator('#table-grid').screenshot());
        const at = (x: number, y: number) => [
          ...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3),
        ];
        const left = grouped ? 40 : 20,
          y = left + 32;
        expect(at(left + 50, y)[0]).toBe(255);
        expect(at(left + 50, y)[1]).toBeLessThan(160);
        expect(at(left + 50, y + 3)).toEqual([255, 255, 255]);
        await page.evaluate(() => (window as any).__tableGridHandle.dispose());
      });

test('rotated borderless tables retain independent row geometry', async ({ page }) => {
  await page.goto('/test/browser/blank.html');
  const result = await page.evaluate(async () => {
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const { tableGrid } = await import('/test/fixtures/table-grid.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const p = presentation();
    p.slides[0].nodes = [tableGrid({ rotation: 90, borders: false })];
    const h = renderSlide(p, p.slides[0]);
    document.body.append(h.element);
    await h.ready;
    const table = h.element.querySelector('table')!,
      svg = h.element.querySelector('svg[data-pptx-table-borders]')!;
    const result = {
      height: svg.getAttribute('height'),
      paths: svg.querySelectorAll('path').length,
      transform: table.parentElement!.style.transform,
    };
    h.dispose();
    return result;
  });
  expect(Number(result.height)).toBeCloseTo(132, 1);
  expect(result.paths).toBe(0);
  expect(result.transform).toContain('rotate(90deg)');
});

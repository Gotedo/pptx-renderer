import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const built of [false, true]) {
  test(`filled marker tips and independent dimensions survive groups: built=${built}`, async ({
    page,
  }) => {
    await page.goto('/test/browser/blank.html');
    const rows = await page.evaluate(
      async ({ built, nonce }) => {
        const { renderSlide } = await import(
          built
            ? `/dist/aiden0z-pptx-renderer.browser.es.js?filledMarkerBuild=${nonce}`
            : '/src/renderer/SlideRenderer.ts'
        );
        const { parseXml } = await import('/src/parser/XmlParser.ts');
        const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
        const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
        const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
        const ns =
          'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
        const p = presentation();
        p.width = 560;
        p.height = 1400;
        const rows = [];
        for (const kind of ['triangle', 'stealth'])
          for (const [w, l, width, length] of [
            ['sm', 'lg', 16, 40],
            ['lg', 'sm', 40, 16],
            ['med', 'med', 24, 24],
          ] as const)
            for (const grouped of [false, true]) {
              const i = rows.length,
                scale = grouped ? 2 : 1,
                y = 60 + i * 110;
              const xml = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${i + 1}" name="Filled"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm><a:off x="${(80 * 9525) / scale}" y="${(y * 9525) / scale}"/><a:ext cx="${(400 * 9525) / scale}" cy="0"/></a:xfrm><a:prstGeom prst="straightConnector1"/><a:noFill/><a:ln w="76200" cap="flat"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:headEnd type="${kind}" w="${w}" len="${l}"/><a:tailEnd type="${kind}" w="${w}" len="${l}"/></a:ln><a:effectLst/></p:spPr></p:cxnSp>`;
              p.slides[0].nodes.push(
                grouped
                  ? parseGroupNode(
                      parseXml(
                        `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5334000" cy="13335000"/><a:chOff x="0" y="0"/><a:chExt cx="2667000" cy="6667500"/></a:xfrm></p:grpSpPr>${xml}</p:grpSp>`,
                      ),
                    )
                  : parseShapeNode(parseXml(`<p:spTree ${ns}>${xml}</p:spTree>`).child('cxnSp')),
              );
              rows.push({ kind, w, l, width, length, grouped, y });
            }
        const h = renderSlide(p, p.slides[0]);
        document.body.style.margin = '0';
        h.element.id = 'filled-marker-slide';
        document.body.append(h.element);
        await h.ready;
        (window as any).__filledMarkerDispose = () => h.dispose();
        return rows;
      },
      { built, nonce: Date.now() },
    );
    const png = PNG.sync.read(await page.locator('#filled-marker-slide').screenshot());
    const coverage = (x: number, y: number) => {
      const at = (y * png.width + x) * 4;
      return png.data[at] > 240 && png.data[at + 1] < 250 && png.data[at + 2] < 250;
    };
    for (const row of rows) {
      const ys = [];
      for (let y = row.y - 30; y < row.y + 30; y++) {
        for (let x = 80; x <= 80 + row.length; x++) {
          if (coverage(x, y)) {
            ys.push(y);
            break;
          }
        }
      }
      expect(ys.length, JSON.stringify(row)).toBeGreaterThan(0);
      expect(
        Math.abs(Math.max(...ys) - Math.min(...ys) + 1 - row.width),
        JSON.stringify(row),
      ).toBeLessThanOrEqual(3);
      if (row.kind === 'stealth' && row.w === 'lg' && row.l === 'sm') {
        expect(coverage(92, row.y + 8), JSON.stringify(row)).toBe(false);
      }
      const xs = [];
      for (let x = 60; x < 500; x++) if (coverage(x, row.y)) xs.push(x);
      expect(Math.min(...xs), JSON.stringify(row)).toBeLessThanOrEqual(82);
      expect(Math.min(...xs), JSON.stringify(row)).toBeGreaterThanOrEqual(79);
      expect(Math.max(...xs), JSON.stringify(row)).toBeGreaterThanOrEqual(478);
      expect(Math.max(...xs), JSON.stringify(row)).toBeLessThanOrEqual(480);
    }
    await page.evaluate(() => (window as any).__filledMarkerDispose());
  });
}

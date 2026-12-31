import { expect, test } from '@playwright/test';

for (const built of [false, true]) {
  test(`EMF fraction slashes retain authored digit glyphs: built=${built}`, async ({ page }) => {
    await page.goto('/test/browser/blank.html');
    const rows = await page.evaluate(
      async ({ built }) => {
        const { renderSlide } = await import(
          built ? '/dist/aiden0z-pptx-renderer.browser.es.js' : '/src/renderer/SlideRenderer.ts'
        );
        const { parseXml } = await import('/src/parser/XmlParser.ts');
        const { parsePicNode } = await import('/src/model/nodes/PicNode.ts');
        const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
        const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
        const { vectorEmf, intRecord } = await import('/test/unit/helpers/vectorEmf.ts');
        const { fractionShapingFont } = await import('/test/fixtures/fractionShapingFont.ts');
        const ns =
          'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
        const rows = [];
        const coverage = (img: HTMLImageElement) => {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(img, 0, 0);
          const bytes = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let ink = 0;
          for (let at = 0; at < bytes.length; at += 4)
            if (bytes[at] > 100 && bytes[at + 1] < 30 && bytes[at + 2] < 30 && bytes[at + 3] > 64)
              ink++;
          return ink;
        };
        for (const mode of ['office', 'gdi', 'powerpoint-mac'] as const)
          for (const nested of [false, true])
            for (const explicit of [false, true])
              for (const text of ['1⁄16', '1/16', '½']) {
                const p = presentation();
                p.width = nested ? 1280 : 640;
                p.height = nested ? 960 : 480;
                const pic = `<p:pic><p:nvPicPr><p:cNvPr id="1" name="fraction"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="fraction"/>${nested ? '<a:srcRect b="50000"/>' : ''}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6096000" cy="4572000"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>`;
                p.slides[0].nodes = [
                  nested
                    ? parseGroupNode(
                        parseXml(
                          `<p:grpSp ${ns}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="9144000"/><a:chOff x="0" y="0"/><a:chExt cx="6096000" cy="4572000"/></a:xfrm></p:grpSpPr>${pic}</p:grpSp>`,
                        ),
                      )
                    : parsePicNode(parseXml(`<p:spTree ${ns}>${pic}</p:spTree>`).child('pic')),
                ];
                p.slides[0].rels.set('fraction', {
                  type: 'image',
                  target: '../media/fraction.emf',
                });
                p.media.set(
                  'ppt/media/fraction.emf',
                  vectorEmf({
                    text,
                    family: 'Own Fraction Fixture',
                    height: -40,
                    dx: explicit ? Array.from(text, () => 30) : undefined,
                    records: [intRecord(24, 0x000000dd)],
                  }),
                );
                const handle = renderSlide(p, p.slides[0], {
                  pdfjs: false,
                  metafileTextMetrics: mode,
                  fontFaces: [{ family: 'Own Fraction Fixture', source: fractionShapingFont() }],
                });
                document.body.append(handle.element);
                await handle.ready;
                const image = handle.element.querySelector('img')!;
                await image.decode();
                const actual = coverage(image),
                  source = await (await fetch(image.src)).text();
                const svg = new DOMParser().parseFromString(source, 'image/svg+xml');
                const node = [...svg.querySelectorAll('text')].find((n) => n.textContent === text)!;
                const retained = node.textContent;
                for (const n of svg.querySelectorAll('text'))
                  n.style.removeProperty('font-feature-settings');
                const url = URL.createObjectURL(
                  new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }),
                );
                const automatic = new Image();
                automatic.src = url;
                await automatic.decode();
                rows.push({
                  mode,
                  nested,
                  explicit,
                  text,
                  retained,
                  actual,
                  automatic: coverage(automatic),
                });
                URL.revokeObjectURL(url);
                handle.dispose();
                handle.element.remove();
              }
        return rows;
      },
      { built },
    );
    for (const row of rows) {
      expect(row.retained, JSON.stringify(row)).toBe(row.text);
      expect(row.actual, JSON.stringify(row)).toBeGreaterThan(50);
      if (row.mode === 'powerpoint-mac' && row.text === '1⁄16')
        expect(row.actual, JSON.stringify(row)).toBeGreaterThan(row.automatic * 2);
      else expect(row.actual, JSON.stringify(row)).toBe(row.automatic);
    }
  });
}

import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

const image = new PNG({ width: 64, height: 16 });
for (let y = 0; y < image.height; y++) {
  for (let x = 0; x < image.width; x++) {
    image.data.set([245, 130, 31, [255, 192, 128, 64][Math.floor(x / 16)]], (y * 64 + x) * 4);
  }
}
const bytes = [...PNG.sync.write(image)];

for (const built of [false, true]) {
  for (const background of ['FFFFFF', '102030']) {
    test(`image alpha keeps native premultiplied bytes: ${background}, built=${built}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      const result = await page.evaluate(
        async ({ bytes, background, built, nonce }) => {
          const { renderSlide } = await import(
            built
              ? `/dist/aiden0z-pptx-renderer.browser.es.js?alphaBuild=${nonce}`
              : '/src/renderer/SlideRenderer.ts'
          );
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const ns =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
          const cache = new Map<string, string>();
          const p = presentation();
          p.width = 300;
          p.height = 600;
          p.media.set('ppt/media/swatches.png', new Uint8Array(bytes));
          p.slides[0].rels.set('image', { type: 'image', target: '../media/swatches.png' });
          const shapes = Array.from(
            { length: 4 },
            (_, i) =>
              `<p:sp><p:nvSpPr><p:cNvPr id="${i + 1}" name="Alpha"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="190500" y="${(20 + i * 60) * 9525}"/><a:ext cx="2438400" cy="381000"/></a:xfrm><a:prstGeom prst="rect"/><a:blipFill><a:blip r:embed="image"><a:alphaModFix amt="2000"/></a:blip><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`,
          );
          p.slides[0].nodes = shapes.map((s) =>
            parseShapeNode(parseXml(`<p:spTree ${ns}>${s}</p:spTree>`).child('sp')),
          );
          const h = renderSlide(p, p.slides[0], { mediaUrlCache: cache });
          document.body.style.margin = '0';
          h.element.style.backgroundColor = '#' + background;
          h.element.id = 'premultiplied-slide';
          document.body.append(h.element);
          await h.ready;
          for (const image of h.element.querySelectorAll('svg image')) {
            const decoded = new Image();
            decoded.src = image.getAttributeNS('http://www.w3.org/1999/xlink', 'href')!;
            await decoded.decode();
          }
          const first = [...h.element.querySelectorAll('svg image')].map((i) =>
            i.getAttributeNS('http://www.w3.org/1999/xlink', 'href'),
          );
          const second = renderSlide(p, p.slides[0], { mediaUrlCache: cache });
          await second.ready;
          const reused = [...second.element.querySelectorAll('svg image')].map((i) =>
            i.getAttributeNS('http://www.w3.org/1999/xlink', 'href'),
          );
          second.dispose();
          (window as any).__alphaDispose = () => {
            h.dispose();
            for (const url of cache.values()) URL.revokeObjectURL(url);
            cache.clear();
          };
          return { first, reused, cacheSize: cache.size };
        },
        { bytes, background, built, nonce: Date.now() },
      );
      const png = PNG.sync.read(await page.locator('#premultiplied-slide').screenshot());
      const samples = [0, 1, 2, 3].map((i) => [
        ...png.data.subarray(
          (40 * png.width + 52 + i * 64) * 4,
          (40 * png.width + 52 + i * 64) * 4 + 3,
        ),
      ]);
      // Direct PowerPoint swatches, including non-opaque source pixels.
      expect(samples).toEqual(
        background === 'FFFFFF'
          ? [
              [255, 253, 251],
              [255, 253, 251],
              [254, 253, 252],
              [255, 255, 254],
            ]
          : [
              [21, 34, 48],
              [20, 33, 47],
              [18, 33, 47],
              [17, 33, 48],
            ],
      );
      expect(new Set(result.first).size).toBe(1);
      expect(result.reused).toEqual(result.first);
      expect(result.cacheSize).toBe(2);
      await page.evaluate(() => (window as any).__alphaDispose());
    });
  }
}

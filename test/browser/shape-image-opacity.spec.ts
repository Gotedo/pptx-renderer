import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

for (const scope of ['slide', 'master', 'layout', 'group']) {
  for (const lazy of [false, true]) {
    test(`shape image opacity preserves text, outline and source alpha: ${scope}, lazy=${lazy}`, async ({
      page,
    }) => {
      await page.goto('/test/browser/blank.html');
      const attributes = await page.evaluate(
        async ({ scope, lazy }) => {
          const { parseXml } = await import('/src/parser/XmlParser.ts');
          const { parseShapeNode } = await import('/src/model/nodes/ShapeNode.ts');
          const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
          const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
          const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 16;
          const context = canvas.getContext('2d')!;
          context.fillStyle = 'red';
          context.fillRect(0, 0, 8, 16);
          context.fillStyle = 'rgba(255,0,0,0.5)';
          context.fillRect(8, 0, 8, 16);
          const data = new Uint8Array(await (await fetch(canvas.toDataURL())).arrayBuffer());
          const p = presentation();
          p.width = 520;
          p.height = 120;
          const scale = scope === 'group' ? 2 : 1;
          const amounts = [undefined, 2000, 0, 100000];
          const shapes = amounts.map(
            (amount, i) =>
              `<p:sp><p:nvSpPr><p:cNvPr id="${i + 1}" name="Alpha ${amount}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${((20 + 120 * i) * 9525) / scale}" y="${(10 * 9525) / scale}"/><a:ext cx="${(80 * 9525) / scale}" cy="${(80 * 9525) / scale}"/></a:xfrm><a:prstGeom prst="rect"/><a:blipFill><a:blip r:embed="image">${amount === undefined ? '' : `<a:alphaModFix amt="${amount}"/>`}</a:blip><a:stretch><a:fillRect/></a:stretch></a:blipFill><a:ln w="38100"><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill></a:ln></p:spPr><p:txBody><a:bodyPr anchor="b" lIns="0" rIns="0" tIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="800"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:latin typeface="Arial"/></a:rPr><a:t>TEXT</a:t></a:r></a:p></p:txBody></p:sp>`,
          );
          const namespaces =
            'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
          const rels = new Map([['image', { type: 'image', target: '../media/watermark.png' }]]);
          p.slides[0].rels = rels;
          if (scope === 'group') {
            p.slides[0].nodes = [
              parseGroupNode(
                parseXml(
                  `<p:grpSp ${namespaces}><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4953000" cy="1143000"/><a:chOff x="0" y="0"/><a:chExt cx="2476500" cy="571500"/></a:xfrm></p:grpSpPr>${shapes.join('')}</p:grpSp>`,
                ),
              ),
            ];
          } else if (scope === 'slide') {
            p.slides[0].nodes = shapes.map((shape) =>
              parseShapeNode(parseXml(`<p:spTree ${namespaces}>${shape}</p:spTree>`).child('sp')),
            );
          } else {
            const tree = parseXml(`<p:spTree ${namespaces}>${shapes.join('')}</p:spTree>`);
            const empty = parseXml(`<p:spTree ${namespaces}/>`);
            p.slideToLayout.set(0, 'layout');
            p.layoutToMaster.set('layout', 'master');
            p.layouts.set('layout', {
              placeholders: [],
              spTree: scope === 'layout' ? tree : empty,
              rels,
              showMasterSp: true,
            });
            p.masters.set('master', {
              placeholders: [],
              textStyles: {},
              colorMap: new Map(),
              spTree: scope === 'master' ? tree : empty,
              rels,
            });
          }
          if (lazy)
            p.mediaResolver = {
              resolve: async () => ({ mediaPath: 'ppt/media/watermark.png', data }),
            };
          else p.media.set('ppt/media/watermark.png', data);
          const handle = renderSlide(p, p.slides[0], { pdfjs: false });
          document.body.style.margin = '0';
          document.body.append(handle.element);
          handle.element.id = 'opacity-slide';
          (window as any).__opacityHandle = handle;
          await handle.ready;
          for (const image of handle.element.querySelectorAll('svg image')) {
            const decoded = new Image();
            decoded.src = image.getAttributeNS('http://www.w3.org/1999/xlink', 'href')!;
            await decoded.decode();
          }
          await document.fonts.ready;
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          return [...handle.element.querySelectorAll('svg image')].map((image) =>
            Number(image.getAttribute('opacity') ?? 1),
          );
        },
        { scope, lazy },
      );
      expect(attributes).toEqual([1, 0.02, 0, 1]);
      const png = PNG.sync.read(await page.locator('#opacity-slide').screenshot());
      const pixel = (x: number, y: number) => [
        ...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3),
      ];
      for (const [i, expected] of [
        [0, [255, 0, 0]],
        [1, [255, 250, 250]],
        [2, [255, 255, 255]],
        [3, [255, 0, 0]],
      ] as const) {
        const actual = pixel(40 + i * 120, 30);
        actual.forEach((v, channel) =>
          expect(Math.abs(v - expected[channel]), `${scope}/${lazy}/${i}`).toBeLessThanOrEqual(1),
        );
        expect(pixel(21 + i * 120, 50)).toEqual([0, 0, 255]);
      }
      expect(pixel(80, 30)[1]).toBeGreaterThanOrEqual(126);
      expect(pixel(80, 30)[1]).toBeLessThanOrEqual(128);
      expect(pixel(200, 30)[1]).toBeGreaterThanOrEqual(252);
      expect(pixel(200, 30)[1]).toBeLessThanOrEqual(254);
      const blackCounts = [0, 1, 2, 3].map((i) => {
        let count = 0;
        for (let y = 60; y < 88; y++)
          for (let x = 25 + i * 120; x < 95 + i * 120; x++) {
            if (pixel(x, y).every((c) => c < 30)) count++;
          }
        return count;
      });
      expect(blackCounts[0]).toBeGreaterThan(0);
      expect(new Set(blackCounts).size).toBe(1);
      await page.evaluate(() => {
        (window as any).__opacityHandle.dispose();
      });
    });
  }
}

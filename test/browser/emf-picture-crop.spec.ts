import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

test.use({ channel: process.env.PLAYWRIGHT_CHANNEL });

function dottedPdf(solid = false): number[] {
  const content = solid ? '1 0 0 rg 0 0 800 3 re f' : '0 0 0 RG 2 w [2 4] 0 d 0 1 m 800 1 l S';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 800 3] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let source = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(source.length);
    source += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const start = source.length;
  source += `xref\n0 5\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => `${String(n).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
  return [...new TextEncoder().encode(source)];
}

test('embedded PDFs honor picture crops, rotation, groups, lazy media and full-source raster size', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const cases = await page.evaluate(async (pdfBytes) => {
    const { parseXml } = await import('/src/parser/XmlParser.ts');
    const { parsePicNode } = await import('/src/model/nodes/PicNode.ts');
    const { parseGroupNode } = await import('/src/model/nodes/GroupNode.ts');
    const { renderSlide } = await import('/src/renderer/SlideRenderer.ts');
    const { renderPdfToImage } = await import('/src/utils/pdfRenderer.ts');
    const { presentation } = await import('/test/fixtures/media-group-coverage.ts');
    const pdfjs = {
      moduleUrl: new URL('/node_modules/pdfjs-dist/build/pdf.min.mjs', location.href).href,
      workerUrl: new URL('/node_modules/pdfjs-dist/build/pdf.worker.min.mjs', location.href).href,
    };
    const pdf = new Uint8Array(pdfBytes);
    const commentSize = Math.ceil((16 + pdf.length) / 4) * 4;
    const emf = new Uint8Array(88 + commentSize + 20);
    const view = new DataView(emf.buffer);
    view.setUint32(0, 1, true);
    view.setUint32(4, 88, true);
    view.setUint32(40, 0x464d4520, true);
    view.setUint32(88, 70, true);
    view.setUint32(92, commentSize, true);
    view.setUint32(96, pdf.length + 4, true);
    emf.set(pdf, 104);
    view.setUint32(88 + commentSize, 14, true);
    view.setUint32(92 + commentSize, 20, true);
    document.body.style.cssText =
      'margin:0;display:grid;grid-template-columns:300px 300px;gap:0;background:white';
    const result = [];
    const crops = [
      { name: 'none', xml: '', full: [80, 12] },
      { name: 'positive', xml: '<a:srcRect l="25000" r="25000"/>', full: [160, 12] },
      {
        name: 'negative-padding',
        xml: '<a:srcRect l="10000" r="80000" t="-200000" b="-100000"/>',
        full: [800, 3],
      },
    ];
    for (const crop of crops)
      for (const rotation of [0, 90])
        for (const grouped of [false, true]) {
          const scale = grouped ? 2 : 1;
          const url = await renderPdfToImage(
            pdf,
            crop.full[0] * scale,
            crop.full[1] * scale,
            pdfjs,
          );
          if (!url) throw Error('The real PDF worker did not render the control');
          const png = new Uint8Array(await (await fetch(url)).arrayBuffer());
          URL.revokeObjectURL(url);
          const name = `${crop.name}-${rotation}-${grouped ? 'group' : 'plain'}`;
          for (const kind of ['emf', 'png']) {
            const p = presentation();
            p.width = 300;
            p.height = 300;
            const xml = `<p:pic xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:nvPicPr><p:cNvPr id="1" name="divider"/></p:nvPicPr><p:blipFill><a:blip r:embed="poster"/>${crop.xml}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm rot="${rotation * 60000}"><a:off x="${50 * 9525}" y="${50 * 9525}"/><a:ext cx="${80 * 9525}" cy="${12 * 9525}"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>`;
            p.slides[0].nodes = grouped
              ? [
                  parseGroupNode(
                    parseXml(
                      `<p:grpSp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2857500" cy="2857500"/><a:chOff x="0" y="0"/><a:chExt cx="1428750" cy="1428750"/></a:xfrm></p:grpSpPr>${xml}</p:grpSp>`,
                    ),
                  ),
                ]
              : [parsePicNode(parseXml(xml))];
            const path = `ppt/media/divider.${kind}`;
            p.slides[0].rels.set('poster', { type: 'image', target: `../media/divider.${kind}` });
            const data = kind === 'emf' ? emf : png;
            const lazy = kind === 'emf' && grouped;
            if (lazy) p.mediaResolver = { resolve: async () => ({ mediaPath: path, data }) };
            else p.media.set(path, data);
            const h = renderSlide(p, p.slides[0], { pdfjs });
            h.element.dataset.case = `${name}-${kind}`;
            document.body.append(h.element);
            await h.ready;
            const img = h.element.querySelector('img');
            if (!img) throw Error(`Missing ${name}-${kind}`);
            await img.decode();
            result.push({ name, kind, lazy, width: img.style.width, height: img.style.height });
          }
        }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    return result;
  }, dottedPdf());
  expect(cases).toHaveLength(24);
  for (let i = 0; i < cases.length; i += 2) {
    const { name } = cases[i];
    const emf = PNG.sync.read(await page.locator(`[data-case="${name}-emf"]`).screenshot());
    const png = PNG.sync.read(await page.locator(`[data-case="${name}-png"]`).screenshot());
    expect(emf.data.equals(png.data), name).toBe(true);
    if (name === 'negative-padding-90-plain') {
      const columns = new Set<number>();
      for (let y = 0; y < emf.height; y++)
        for (let x = 0; x < emf.width; x++) {
          if (emf.data[(y * emf.width + x) * 4] < 200) columns.add(x);
        }
      expect(columns.size).toBeGreaterThan(0);
      expect(columns.size).toBeLessThanOrEqual(3);
    }
  }
});

test('thin PDF previews fill their rounded raster without adding transparent padding', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const result = await page.evaluate(async (bytes) => {
    const { renderPdfToImage } = await import('/src/utils/pdfRenderer.ts');
    const url = await renderPdfToImage(new Uint8Array(bytes), 80, 0.3, {
      moduleUrl: new URL('/node_modules/pdfjs-dist/build/pdf.min.mjs', location.href).href,
      workerUrl: new URL('/node_modules/pdfjs-dist/build/pdf.worker.min.mjs', location.href).href,
    });
    if (!url) throw Error('PDF preview missing');
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const pixel = [...ctx.getImageData(40, 0, 1, 1).data];
    URL.revokeObjectURL(url);
    return { width: image.naturalWidth, height: image.naturalHeight, pixel };
  }, dottedPdf(true));
  expect(result).toEqual({ width: 80, height: 1, pixel: [255, 0, 0, 255] });
});

test('expanded PDF crop requests retain a bounded raster allocation', async ({ page }) => {
  await page.goto('/test/browser/blank.html');
  const result = await page.evaluate(async (bytes) => {
    const { renderPdfToImage } = await import('/src/utils/pdfRenderer.ts');
    const url = await renderPdfToImage(new Uint8Array(bytes), 12000, 45, {
      moduleUrl: new URL('/node_modules/pdfjs-dist/build/pdf.min.mjs', location.href).href,
      workerUrl: new URL('/node_modules/pdfjs-dist/build/pdf.worker.min.mjs', location.href).href,
    });
    if (!url) throw Error('PDF preview missing');
    const image = new Image();
    image.src = url;
    await image.decode();
    URL.revokeObjectURL(url);
    return { width: image.naturalWidth, height: image.naturalHeight };
  }, dottedPdf(true));
  expect(result.width).toBeLessThanOrEqual(8192);
  expect(result.width * result.height).toBeLessThanOrEqual(16_777_216);
});

test('fresh and cached EMF bitmaps retain independent picture crops', async ({ page }) => {
  await page.goto('/test/browser/blank.html');
  await page.evaluate(async () => {
    const { picture, bitmapEmf } = await import('/test/fixtures/media-group-coverage.ts');
    const { createMockRenderContext } = await import('/test/unit/helpers/mockContext.ts');
    const { renderImage } = await import('/src/renderer/ImageRenderer.ts');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    canvas.getContext('2d')!.fillStyle = '#ff0000';
    canvas.getContext('2d')!.fillRect(0, 0, 1, 1);
    const png = new Uint8Array(await (await fetch(canvas.toDataURL())).arrayBuffer());
    const emfCtx = createMockRenderContext();
    emfCtx.asyncTasks = [];
    emfCtx.slide.rels.set('poster', { type: 'image', target: '../media/picture.emf' });
    emfCtx.presentation.media.set('ppt/media/picture.emf', bitmapEmf());
    const pngCtx = createMockRenderContext();
    pngCtx.slide.rels.set('poster', { type: 'image', target: '../media/picture.png' });
    pngCtx.presentation.media.set('ppt/media/picture.png', png);
    document.body.style.cssText =
      'margin:0;display:grid;grid-template-columns:200px 200px;background:white';
    for (const cropped of [true, false])
      for (const [kind, ctx] of [
        ['emf', emfCtx],
        ['png', pngCtx],
      ] as const) {
        const node = picture();
        node.position = { x: 50, y: 50 };
        node.size = { w: 80, h: 12 };
        if (cropped) {
          node.crop = { left: 0.1, right: 0.8, top: -2, bottom: -1 };
          node.rotation = 90;
        }
        const host = document.createElement('div');
        host.style.cssText = 'position:relative;width:200px;height:140px';
        host.dataset.bitmapCase = `${cropped}-${kind}`;
        host.append(renderImage(node, ctx));
        document.body.append(host);
        await Promise.all(ctx.asyncTasks ?? []);
        await host.querySelector('img')!.decode();
      }
  });
  for (const cropped of [true, false]) {
    const a = PNG.sync.read(await page.locator(`[data-bitmap-case="${cropped}-emf"]`).screenshot());
    const b = PNG.sync.read(await page.locator(`[data-bitmap-case="${cropped}-png"]`).screenshot());
    expect(a.data.equals(b.data)).toBe(true);
  }
});

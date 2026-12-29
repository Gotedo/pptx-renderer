import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderImage } from '../../../src/renderer/ImageRenderer';
import { parsePicNode } from '../../../src/model/nodes/PicNode';
import { parseXml } from '../../../src/parser/XmlParser';
import * as emf from '../../../src/utils/emfParser';
import * as pdf from '../../../src/utils/pdfRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

const mediaPath = 'ppt/media/divider.emf';

function picture(crop = '', extra = '', width = 80, height = 12) {
  return parsePicNode(
    parseXml(`<p:pic xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:nvPicPr><p:cNvPr id="1" name="Cropped EMF divider"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="rId1"/>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill>
      <p:spPr><a:xfrm rot="5400000"><a:off x="0" y="0"/>
        <a:ext cx="${width * 9525}" cy="${height * 9525}"/></a:xfrm>
        <a:prstGeom prst="${extra || 'rect'}"/></p:spPr>
    </p:pic>`),
  );
}

function context() {
  const ctx = createMockRenderContext();
  ctx.asyncTasks = [];
  ctx.slide.rels.set('rId1', { type: 'image', target: '../media/divider.emf' });
  ctx.presentation.media.set(mediaPath, new Uint8Array([1]));
  return ctx;
}

const paddedCrop = '<a:srcRect l="10000" r="80000" t="-200000" b="-100000"/>';

describe('EMF picture crop and raster reuse', () => {
  beforeEach(() => {
    vi.spyOn(emf, 'parseEmfContent').mockReturnValue({ type: 'pdf', data: new Uint8Array([1]) });
    vi.spyOn(pdf, 'renderPdfToImage').mockImplementation(
      async () => `blob:pdf-${vi.mocked(pdf.renderPdfToImage).mock.calls.length}`,
    );
  });

  afterEach(() => vi.restoreAllMocks());

  it('renders the full PDF source before applying negative crop padding and rotation (Biotherm slide 5)', async () => {
    const ctx = context();
    const wrapper = renderImage(picture(paddedCrop), ctx);
    await Promise.all(ctx.asyncTasks!);

    const [data, width, height] = vi.mocked(pdf.renderPdfToImage).mock.calls[0];
    expect(data).toBeInstanceOf(Uint8Array);
    expect(width).toBeCloseTo(800);
    expect(height).toBe(3);
    const img = wrapper.querySelector('img')!;
    expect(parseFloat(img.style.width)).toBeCloseTo(800);
    expect(parseFloat(img.style.height)).toBe(3);
    expect(parseFloat(img.style.marginLeft)).toBeCloseTo(-80);
    expect(parseFloat(img.style.marginTop)).toBe(6);
    expect(wrapper.style.overflow).toBe('hidden');
    expect(wrapper.style.transform).toBe('rotate(90deg)');
  });

  it('applies ordinary positive source cropping to an embedded PDF', async () => {
    const ctx = context();
    const wrapper = renderImage(
      picture('<a:srcRect l="10000" r="10000" t="20000" b="20000"/>', '', 200, 100),
      ctx,
    );
    await Promise.all(ctx.asyncTasks!);
    const img = wrapper.querySelector('img')!;
    expect(parseFloat(img.style.width)).toBe(250);
    expect(parseFloat(img.style.height)).toBeCloseTo(166.6667);
    expect(parseFloat(img.style.marginLeft)).toBe(-25);
    expect(parseFloat(img.style.marginTop)).toBeCloseTo(-33.3333);
  });

  it.each(['', '<a:srcRect l="50000" r="50000"/>'])(
    'keeps uncropped and degenerate-crop sources at the frame size: %s',
    async (crop) => {
      const ctx = context();
      const wrapper = renderImage(picture(crop), ctx);
      await Promise.all(ctx.asyncTasks!);
      expect(pdf.renderPdfToImage).toHaveBeenCalledWith(
        expect.any(Uint8Array),
        80,
        12,
        undefined,
        undefined,
      );
      const img = wrapper.querySelector('img')!;
      expect(img.style.width).toBe('100%');
      expect(img.style.height).toBe('100%');
      expect(img.style.marginLeft).toBe('');
    },
  );

  it('caches PDF rasters by full-source dimensions while reusing repeated equal-size requests', async () => {
    const ctx = context();
    renderImage(picture(paddedCrop), ctx);
    await Promise.all(ctx.asyncTasks!);
    renderImage(picture(), ctx);
    await Promise.all(ctx.asyncTasks!);
    renderImage(picture(paddedCrop), ctx);
    renderImage(picture(), ctx);
    await Promise.all(ctx.asyncTasks!);

    expect(pdf.renderPdfToImage).toHaveBeenCalledTimes(2);
    expect(vi.mocked(pdf.renderPdfToImage).mock.calls.map((args) => args.slice(1, 3))).toEqual([
      [expect.closeTo(800), 3],
      [80, 12],
    ]);
  });

  it('applies each picture crop independently when the full PDF raster is shared', async () => {
    const ctx = context();
    const first = renderImage(picture(paddedCrop), ctx);
    await Promise.all(ctx.asyncTasks!);
    const second = renderImage(
      picture('<a:srcRect l="80000" r="10000" t="-200000" b="-100000"/>'),
      ctx,
    );
    await Promise.all(ctx.asyncTasks!);
    expect(pdf.renderPdfToImage).toHaveBeenCalledTimes(1);
    expect(first.querySelector('img')!.src).toBe(second.querySelector('img')!.src);
    expect(parseFloat(second.querySelector('img')!.style.marginLeft)).toBeCloseTo(-640);
  });

  it('uses the same crop path for cached EMF bitmaps', () => {
    vi.mocked(emf.parseEmfContent).mockReturnValue({ type: 'bitmap', imageData: {} as ImageData });
    const ctx = context();
    ctx.mediaUrlCache.set(`${mediaPath}:emf-bitmap`, 'blob:bitmap');
    const wrapper = renderImage(picture(paddedCrop), ctx);
    const img = wrapper.querySelector('img')!;
    expect(parseFloat(img.style.width)).toBeCloseTo(800);
    expect(parseFloat(img.style.height)).toBe(3);
    expect(parseFloat(img.style.marginTop)).toBe(6);
    expect(pdf.renderPdfToImage).not.toHaveBeenCalled();
  });

  it('honors nonrectangular geometry on the decoded EMF picture', async () => {
    const ctx = context();
    const wrapper = renderImage(picture(paddedCrop, 'ellipse'), ctx);
    await Promise.all(ctx.asyncTasks!);
    const image = wrapper.querySelector('svg image')!;
    expect(image).not.toBeNull();
    expect(Number(image.getAttribute('width'))).toBeCloseTo(800);
    expect(Number(image.getAttribute('height'))).toBe(3);
    expect(wrapper.querySelector('clipPath')).not.toBeNull();
  });

  it('preserves source cropping when the EMF media resolves lazily', async () => {
    const ctx = context();
    ctx.presentation.media.clear();
    ctx.presentation.mediaResolver = {
      resolve: async () => ({ mediaPath, data: new Uint8Array([1]) }),
    };
    const wrapper = renderImage(picture(paddedCrop), ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(parseFloat(wrapper.querySelector('img')!.style.height)).toBe(3);
    expect(parseFloat(wrapper.querySelector('img')!.style.marginTop)).toBe(6);
  });
});

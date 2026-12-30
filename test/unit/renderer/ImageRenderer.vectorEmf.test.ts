import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderImage } from '../../../src/renderer/ImageRenderer';
import { parsePicNode } from '../../../src/model/nodes/PicNode';
import { parseXml } from '../../../src/parser/XmlParser';
import * as vector from '../../../src/utils/vectorEmfRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { vectorEmf } from '../helpers/vectorEmf';

function picture() {
  return parsePicNode(
    parseXml(
      '<p:pic xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:nvPicPr><p:cNvPr id="1" name="vector"/><p:nvPicPr/></p:nvPicPr><p:blipFill><a:blip r:embed="image"/><a:srcRect l="10000"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="952500"/></a:xfrm><a:prstGeom prst="rect"/></p:spPr></p:pic>',
    ),
  );
}
function context() {
  const ctx = createMockRenderContext();
  ctx.asyncTasks = [];
  ctx.slide.rels.set('image', { type: 'image', target: '../media/vector.emf' });
  ctx.presentation.media.set('ppt/media/vector.emf', vectorEmf());
  return ctx;
}
beforeEach(() => {
  vi.spyOn(vector, 'renderVectorEmfSvg').mockResolvedValue(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><path d="M0 0h100v100z"/></svg>',
  );
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      decode() {
        return Promise.resolve();
      }
    },
  );
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:vector');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('vector EMF picture lifecycle', () => {
  it('versions Mac rectangular clipping by full uncropped picture size', async () => {
    const ctx = context();
    ctx.metafileTextMetrics = 'powerpoint-mac';
    const first = picture();
    first.crop = { left: 0.5, top: 0, right: 0, bottom: 0 };
    renderImage(first, ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(vector.renderVectorEmfSvg).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ rasterSize: { width: 400, height: 100 } }),
    );
    const second = picture();
    second.size.w = 400;
    second.crop = undefined;
    renderImage(second, ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(vector.renderVectorEmfSvg).toHaveBeenCalledTimes(1);
    second.size.w = 200;
    renderImage(second, ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(vector.renderVectorEmfSvg).toHaveBeenCalledTimes(2);
    expect(vector.renderVectorEmfSvg).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ rasterSize: { width: 200, height: 100 } }),
    );
  });
  it('keeps Office clipping independent of picture raster dimensions', async () => {
    const ctx = context();
    const first = picture();
    renderImage(first, ctx);
    await Promise.all(ctx.asyncTasks!);
    first.size.w *= 2;
    renderImage(first, ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(vector.renderVectorEmfSvg).toHaveBeenCalledTimes(1);
    expect(vector.renderVectorEmfSvg).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ rasterSize: undefined }),
    );
  });
  it('awaits the decoder and uses the existing picture crop path', async () => {
    const ctx = context(),
      el = renderImage(picture(), ctx);
    await Promise.all(ctx.asyncTasks!);
    const img = el.querySelector('img');
    expect(img).not.toBeNull();
    expect(img?.src).toBe('blob:vector');
    expect(parseFloat(img!.style.width)).toBeCloseTo(200 / 0.9);
    expect(parseFloat(img!.style.marginLeft)).toBeCloseTo(-20 / 0.9);
  });
  it('reuses vector output while separating font configurations', async () => {
    const ctx = context();
    renderImage(picture(), ctx);
    await Promise.all(ctx.asyncTasks!);
    renderImage(picture(), ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(vector.renderVectorEmfSvg).toHaveBeenCalledTimes(1);
    ctx.fontFaces = [{ family: 'Other', source: 'local(Arial)' }];
    renderImage(picture(), ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(vector.renderVectorEmfSvg).toHaveBeenCalledTimes(2);
  });
  it('does not publish a resource after a slide is disposed', async () => {
    const ctx = context(),
      controller = new AbortController();
    ctx.signal = controller.signal;
    vi.mocked(vector.renderVectorEmfSvg).mockImplementation(async () => {
      controller.abort();
      return '<svg/>';
    });
    const el = renderImage(picture(), ctx);
    await Promise.all(ctx.asyncTasks!);
    expect(el.querySelector('img')).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(ctx.mediaUrlCache.size).toBe(0);
  });
  it('settles gracefully when the decoder refuses or throws', async () => {
    for (const value of ['null', 'throw']) {
      const ctx = context();
      vi.mocked(vector.renderVectorEmfSvg).mockImplementation(async () => {
        if (value === 'throw') throw Error('unsupported');
        return null;
      });
      const el = renderImage(picture(), ctx);
      await expect(Promise.all(ctx.asyncTasks!)).resolves.toBeDefined();
      expect(el.querySelector('img')).toBeNull();
    }
  });
});

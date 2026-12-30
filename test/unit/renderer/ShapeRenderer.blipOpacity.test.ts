import { describe, expect, it } from 'vitest';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { parseXml } from '../../../src/parser/XmlParser';
import { renderShape } from '../../../src/renderer/ShapeRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

function shape(effect: string) {
  return parseShapeNode(
    parseXml(
      `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <p:nvSpPr><p:cNvPr id="1" name="Watermark"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm>
        <a:prstGeom prst="ellipse"/><a:blipFill><a:blip r:embed="image">${effect}</a:blip>
        <a:stretch><a:fillRect/></a:stretch></a:blipFill>
        <a:ln w="38100"><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill></a:ln>
      </p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="1200"/>
        <a:t>Visible text</a:t></a:r></a:p></p:txBody>
    </p:sp>`,
    ),
  );
}

function context(lazy = false) {
  const ctx = createMockRenderContext();
  ctx.asyncTasks = [];
  ctx.slide.rels.set('image', { type: 'image', target: '../media/watermark.png' });
  const data = new Uint8Array([137, 80, 78, 71]);
  if (lazy)
    ctx.presentation.mediaResolver = {
      resolve: async () => ({ mediaPath: 'ppt/media/watermark.png', data }),
    };
  else ctx.presentation.media.set('ppt/media/watermark.png', data);
  return ctx;
}

describe('shape image-fill opacity', () => {
  it.each([false, true])('applies authored 2% alpha only to the image (lazy=%s)', async (lazy) => {
    const ctx = context(lazy);
    const element = renderShape(shape('<a:alphaModFix amt="2000"/>'), ctx);
    await Promise.all(ctx.asyncTasks!);
    const image = element.querySelector('svg image')!;
    expect(image).not.toBeNull();
    expect(Number(image.getAttribute('opacity') ?? 1)).toBe(0.02);
    expect(image.getAttribute('clip-path')).toMatch(/^url\(#shape-clip-/);
    expect(element.style.opacity).toBe('');
    expect(element.querySelector('svg')!.style.opacity).toBe('');
    expect(element.querySelector('[stroke="#0000FF"]')).not.toBeNull();
    expect(element.textContent).toContain('Visible text');
  });

  it.each([
    ['<a:alphaModFix amt="0"/>', 0],
    ['<a:alphaModFix amt="100000"/>', 1],
    ['<a:alphaModFix/>', 1],
    ['', 1],
  ])('preserves zero, full and omitted image alpha: %s', (effect, expected) => {
    const element = renderShape(shape(effect), context());
    expect(Number(element.querySelector('svg image')!.getAttribute('opacity') ?? 1)).toBe(expected);
  });
});

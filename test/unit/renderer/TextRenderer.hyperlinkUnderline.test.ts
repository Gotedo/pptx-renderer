import { describe, expect, it } from 'vitest';
import { parseXml } from '../../../src/parser/XmlParser';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

describe('PowerPoint hyperlink underline', () => {
  it.each(['internal', 'external', 'unresolved', 'unsafe', 'plain', 'shape'])(
    'handles u="none" on %s links',
    (kind) => {
      const ctx = createMockRenderContext();
      ctx.slide.slidePath = 'ppt/slides/slide1.xml';
      ctx.presentation.slides = [
        ctx.slide,
        { ...ctx.slide, index: 1, slidePath: 'ppt/slides/slide2.xml' },
      ];
      ctx.slide.rels.set(
        'jump',
        kind === 'internal' || kind === 'shape'
          ? { type: 'slide', target: 'slide2.xml' }
          : {
              type: 'hyperlink',
              target: kind === 'unsafe' ? 'javascript:alert(1)' : 'https://example.com/',
              targetMode: 'External',
            },
      );
      const link =
        kind === 'plain'
          ? ''
          : `<a:hlinkClick r:id="${kind === 'unresolved' ? 'missing' : 'jump'}" ${kind === 'internal' || kind === 'shape' ? 'action="ppaction://hlinksldjump"' : ''}/>`;
      const node = parseShapeNode(
        parseXml(
          `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:nvSpPr><p:cNvPr id="1" name="Link">${kind === 'shape' ? link : ''}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr u="none">${kind === 'shape' ? '' : link}</a:rPr><a:t>AgQp</a:t></a:r></a:p></p:txBody></p:sp>`,
        ),
      );
      const container = document.createElement('div');
      renderTextBody(node.textBody!, undefined, ctx, container);
      const text = container.querySelector<HTMLElement>('a,span')!;
      expect(text.style.textDecoration.includes('underline')).toBe(
        kind === 'internal' || kind === 'external',
      );
    },
  );
});

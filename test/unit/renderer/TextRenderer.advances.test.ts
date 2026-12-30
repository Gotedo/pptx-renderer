import { describe, expect, it, vi } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function fixture(baseline = 0) {
  return {
    bodyProperties: xmlNode('<bodyPr><normAutofit fontScale="92500"/></bodyPr>'),
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          '<pPr><buNone/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>',
        ),
        runs: [
          { text: 'Native ', properties: xmlNode('<rPr b="1"/>') },
          { text: 'advances', properties: xmlNode(`<rPr b="0" i="1" baseline="${baseline}"/>`) },
        ],
      },
    ],
  };
}

describe('native text advances', () => {
  it('waits for derived faces before measuring paragraph cells and wrapping', async () => {
    const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      font: '',
      measureText: () => ({ fontBoundingBoxAscent: 20, fontBoundingBoxDescent: 5 }),
    } as unknown as CanvasRenderingContext2D);
    try {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      const context = createMockRenderContext();
      context.configuredFontsReady = Promise.resolve();
      context.asyncTasks = [];
      context.fontAdvanceFont = () => ({ family: '__pptxAdvancePending', ready: pending });
      const body = fixture();
      body.paragraphs[0].properties = xmlNode(
        '<pPr><lnSpc><spcPct val="107000"/></lnSpc><buNone/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>',
      );
      const container = document.createElement('div');
      renderTextBody(body, undefined, context, container);
      await context.configuredFontsReady;
      await Promise.resolve();
      expect((container.firstElementChild as HTMLElement).style.fontSize).toBe('18.5pt');
      release();
      await Promise.all(context.asyncTasks);
      expect((container.firstElementChild as HTMLElement).style.fontSize).toBe('19pt');
    } finally {
      spy.mockRestore();
    }
  });
  it('selects each physical run size and style without losing the authored fallback stack', async () => {
    const context = createMockRenderContext();
    context.asyncTasks = [];
    const ready = Promise.resolve();
    context.fontAdvanceFont = vi.fn(() => ({ family: '__pptxAdvanceTest', ready }));
    const container = document.createElement('div');
    renderTextBody(fixture(), undefined, context, container);
    expect(context.fontAdvanceFont).toHaveBeenNthCalledWith(1, 'Arial', 19, true, false);
    expect(context.fontAdvanceFont).toHaveBeenNthCalledWith(2, 'Arial', 19, false, true);
    for (const span of container.querySelectorAll('span')) {
      expect(span.style.fontFamily).toContain('__pptxAdvanceTest');
      expect(span.style.fontFamily).toContain('Arial');
    }
    expect(context.asyncTasks.filter((p) => p === ready)).toHaveLength(2);
    await Promise.all(context.asyncTasks);
  });
  it('uses the final superscript size rather than the ordinary run size', () => {
    const context = createMockRenderContext();
    context.fontAdvanceFont = vi.fn(() => undefined);
    renderTextBody(fixture(30000), undefined, context, document.createElement('div'));
    expect(context.fontAdvanceFont).toHaveBeenNthCalledWith(
      2,
      'Arial',
      20 * 0.925 * 0.65,
      false,
      true,
    );
  });
  it('retains vertical text layout and unsupported font sources', () => {
    const context = createMockRenderContext();
    context.fontAdvanceFont = vi.fn(() => undefined);
    const vertical = document.createElement('div');
    renderTextBody(fixture(), undefined, context, vertical, { isVerticalText: true });
    expect(context.fontAdvanceFont).not.toHaveBeenCalled();
    const ordinary = document.createElement('div');
    renderTextBody(fixture(), undefined, context, ordinary);
    expect(ordinary.querySelector('span')!.style.fontFamily).toContain('Arial');
    expect(ordinary.querySelector('span')!.style.fontFamily).not.toContain('__pptxAdvance');
  });
});

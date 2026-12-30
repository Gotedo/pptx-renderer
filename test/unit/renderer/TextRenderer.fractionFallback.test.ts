import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

const metrics = (family: string) => ({
  hasGlyph: (cp: number) => family === 'Cambria Math' || cp !== 0x215b,
});
const body = (pPr = '<pPr/>', symbol = '') => ({
  bodyProperties: xmlNode('<bodyPr wrap="square"><noAutofit/></bodyPr>'),
  paragraphs: [
    {
      properties: xmlNode(pPr),
      runs: [
        {
          text: 'A ⅛ V',
          properties: xmlNode(`<rPr sz="2400"><latin typeface="Primary"/>${symbol}</rPr>`),
        },
      ],
      level: 0,
    },
  ],
});

describe('fraction fallback settlement through text layout', () => {
  it('awaits configured faces before selecting a fallback and joins the render tasks', async () => {
    let settle!: () => void;
    const ready = new Promise<void>((resolve) => (settle = resolve));
    const ctx = createMockRenderContext({
      configuredFontsReady: ready,
      fontFaceMetrics: metrics,
      asyncTasks: [],
    });
    const container = document.createElement('div');
    renderTextBody(body(), undefined, ctx, container);
    expect(container.querySelector('[data-pptx-fraction-fallback]')).toBeNull();
    settle();
    await Promise.all(ctx.asyncTasks!);
    expect(container.querySelector('[data-pptx-fraction-fallback]')?.textContent).toBe('⅛');
    expect(container.textContent).toBe('A ⅛ V');
  });
  it.each(['failed', 'aborted'])(
    'retains existing text after %s font settlement',
    async (reason) => {
      let settle!: () => void,
        registered = true;
      const controller = new AbortController();
      const ready = new Promise<void>((resolve) => (settle = resolve));
      const ctx = createMockRenderContext({
        configuredFontsReady: ready,
        signal: controller.signal,
        fontFaceMetrics: (family) => (registered ? metrics(family) : undefined),
        asyncTasks: [],
      });
      const container = document.createElement('div');
      renderTextBody(body(), undefined, ctx, container);
      if (reason === 'failed') registered = false;
      else controller.abort();
      settle();
      await Promise.all(ctx.asyncTasks!);
      expect(container.querySelector('[data-pptx-fraction-fallback]')).toBeNull();
      expect(container.textContent).toBe('A ⅛ V');
    },
  );
  it.each(['vertical', 'rtl', 'symbol'])('preserves the unverified %s path', (mode) => {
    const container = document.createElement('div');
    renderTextBody(
      body(
        mode === 'rtl' ? '<pPr rtl="1"/>' : '<pPr/>',
        mode === 'symbol' ? '<sym typeface="Symbol"/>' : '',
      ),
      undefined,
      createMockRenderContext({ fontFaceMetrics: metrics }),
      container,
      { isVerticalText: mode === 'vertical' },
    );
    expect(container.querySelector('[data-pptx-fraction-fallback]')).toBeNull();
    expect(container.textContent).toBe('A ⅛ V');
  });
});

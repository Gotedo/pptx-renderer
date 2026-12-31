import { describe, expect, it, vi, afterEach } from 'vitest';
import { parseXml } from '../../../src/parser/XmlParser';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

afterEach(() => vi.restoreAllMocks());
function setup({
  fit = 'spAutoFit',
  spacing = '<a:spcPct val="200000"/>',
  wrap = 'square',
  mixed = false,
  text = 'AgQp',
  vertical = false,
  table = false,
  abort = false,
  canvas = true,
  embedded = false,
  metrics = false,
  fontSize = 20,
  trailingBreak = false,
  bullet = '•',
  markerFont = 'Arial',
  invalidVariant = false,
} = {}) {
  const c = {
    font: '',
    measureText() {
      return {
        fontBoundingBoxAscent:
          invalidVariant && this.font.includes('italic')
            ? NaN
            : this.font.includes('Avenir')
              ? 25
              : 20,
        fontBoundingBoxDescent: this.font.includes('Avenir') ? 5 : 6,
      };
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas ? (c as unknown as CanvasRenderingContext2D) : null,
  );
  const bulletXml =
    bullet === 'number' ? '<a:buAutoNum type="arabicPeriod"/>' : `<a:buChar char="${bullet}"/>`;
  const s = parseShapeNode(
    parseXml(
      `<p:sp xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvSpPr><p:cNvPr id="1" name="Spaced bullets"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr wrap="${wrap}"><a:${fit}/></a:bodyPr><a:lstStyle/><a:p><a:pPr marL="342900" indent="-342900"><a:lnSpc>${spacing}</a:lnSpc><a:buFont typeface="${markerFont}"/>${bulletXml}<a:defRPr sz="${fontSize * 100}" b="1"><a:latin typeface="Avenir Next LT Pro"/></a:defRPr></a:pPr><a:r><a:rPr sz="${fontSize * 100}" b="1"><a:latin typeface="Avenir Next LT Pro"/></a:rPr><a:t>${text}</a:t></a:r>${mixed ? '<a:r><a:rPr b="0" i="1"/><a:t>Mixed</a:t></a:r>' : ''}${trailingBreak ? '<a:br/>' : ''}</a:p></p:txBody></p:sp>`,
    ),
  );
  const ctx = createMockRenderContext();
  if (embedded) ctx.usedEmbeddedFontFamilies = new Set(['Avenir Next LT Pro']);
  if (metrics) ctx.fontLineHeightUnit = () => 1.2;
  ctx.asyncTasks = [];
  ctx.configuredFontsReady = Promise.resolve();
  const controller = new AbortController();
  ctx.signal = controller.signal;
  const container = document.createElement('div');
  renderTextBody(s.textBody!, undefined, ctx, container, {
    isVerticalText: vertical,
    isTableText: table,
  });
  if (abort) controller.abort();
  return { ctx, paragraph: container.firstElementChild as HTMLElement };
}
describe('native spacious bullet baseline', () => {
  it.each(['spAutoFit', 'noAutofit'])(
    'places text and a different bullet font on the same native baseline for %s',
    async (fit) => {
      const { ctx, paragraph } = setup({ fit });
      await Promise.all(ctx.asyncTasks!);
      expect(paragraph.style.lineHeight).toBe('2.4');
      expect(paragraph.style.fontFamily).toContain('Avenir Next LT Pro');
      const marker = paragraph.firstElementChild as HTMLElement,
        glyph = paragraph.lastElementChild as HTMLElement;
      expect(marker.style.position).toBe('absolute');
      expect(marker.style.top).toBe('9px');
      expect(marker.style.fontWeight).toBe('normal');
      expect(glyph.style.top).toBe('6px');
    },
  );
  it.each([110000, 150000, 200000, 300000])(
    'shares the native cell across regular, bold and italic runs at %s',
    async (percent) => {
      const { ctx, paragraph } = setup({ mixed: true, spacing: `<a:spcPct val="${percent}"/>` });
      await Promise.all(ctx.asyncTasks!);
      expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo((1.2 * percent) / 100000);
      const runs = [...paragraph.children].slice(1) as HTMLElement[];
      expect(runs[0].style.fontWeight).toBe('bold');
      expect(runs[1].style.fontWeight).toBe('normal');
      expect(runs[1].style.fontStyle).toBe('italic');
      expect(runs[1].style.top).toBe(runs[0].style.top);
    },
  );
  it.each(['spAutoFit', 'noAutofit'])(
    'uses the percentage line cell for themed automatic numbering in %s',
    async (fit) => {
      const { ctx, paragraph } = setup({
        fit,
        bullet: 'number',
        markerFont: '+mj-lt',
        spacing: '<a:spcPct val="150000"/>',
      });
      await Promise.all(ctx.asyncTasks!);
      expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(1.8);
      const marker = paragraph.firstElementChild as HTMLElement;
      expect(marker.style.fontWeight).toBe('bold');
      expect(marker.style.fontStyle).toBe('normal');
      expect(marker.style.lineHeight).toBe('48px');
      expect((paragraph.lastElementChild as HTMLElement).style.top).not.toBe('');
    },
  );
  it.each([
    { fit: 'normAutofit' },
    { spacing: '<a:spcPct val="100000"/>' },
    { spacing: '<a:spcPts val="3000"/>' },
    { wrap: 'none' },
    { mixed: true, invalidVariant: true },
    { vertical: true },
    { table: true },
    { abort: true },
    { metrics: true },
  ])('keeps the numbered-list opt-out %j', async (options) => {
    const { ctx, paragraph } = setup({ ...options, bullet: 'number' });
    await Promise.all(ctx.asyncTasks!);
    expect((paragraph.lastElementChild as HTMLElement).style.top).toBe('');
  });
  it.each([
    { fit: 'normAutofit' },
    { spacing: '<a:spcPct val="100000"/>' },
    { spacing: '<a:spcPct val="350000"/>' },
    { spacing: '<a:spcPts val="3000"/>' },
    { wrap: 'none' },
    { mixed: true, invalidVariant: true },
    { text: '中文' },
    { vertical: true },
    { table: true },
    { abort: true },
    { canvas: false },
    { embedded: true },
    { metrics: true },
    { fontSize: 0 },
    { fontSize: 0.2 },
    { trailingBreak: true },
    { bullet: '*' },
    { markerFont: '+mj-lt' },
  ])('preserves the opt-out %j', async (options) => {
    const { ctx, paragraph } = setup(options);
    await Promise.all(ctx.asyncTasks!);
    expect((paragraph.lastElementChild as HTMLElement).style.top).toBe('');
  });
});

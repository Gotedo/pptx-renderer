import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTextBody, type RenderTextBodyOptions } from '../../../src/renderer/TextRenderer';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

afterEach(() => vi.restoreAllMocks());

function fixture({
  fit = 'noAutofit',
  spacing = '<spcPct val="110000"/>',
  inherited = false,
  bigSize = 24,
} = {}): TextBody {
  const line = `<lnSpc>${spacing}</lnSpc>`;
  return {
    bodyProperties: xmlNode(`<bodyPr><${fit}/></bodyPr>`),
    listStyle: inherited ? xmlNode(`<lstStyle><lvl1pPr>${line}</lvl1pPr></lstStyle>`) : undefined,
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          `<pPr>${inherited ? '' : line}<buNone/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>`,
        ),
        runs: [
          { text: 'Large ', properties: xmlNode(`<rPr sz="${bigSize * 100}" b="1"/>`) },
          { text: 'body', properties: xmlNode('<rPr sz="2000" b="0"/>') },
          { text: '\n', properties: xmlNode('<rPr sz="2000"/>') },
          { text: 'Later body', properties: xmlNode('<rPr sz="2000" b="0"/>') },
        ],
      },
    ],
  };
}

function render(
  body = fixture(),
  options: RenderTextBodyOptions = {},
  { abort = false, canvas = true, invalid = false, embedded = false, override = false } = {},
) {
  const metrics = {
    font: '',
    measureText() {
      return {
        fontBoundingBoxAscent: invalid ? NaN : this.font.includes('24pt') ? 28 : 24,
        fontBoundingBoxDescent: this.font.includes('24pt') ? 8 : 6,
      };
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas ? (metrics as unknown as CanvasRenderingContext2D) : null,
  );
  const ctx = createMockRenderContext();
  ctx.asyncTasks = [];
  ctx.configuredFontsReady = Promise.resolve();
  if (embedded) ctx.usedEmbeddedFontFamilies = new Set(['Arial']);
  if (override) ctx.fontLineHeightUnit = () => 1.25;
  const controller = new AbortController();
  ctx.signal = controller.signal;
  const container = document.createElement('div');
  renderTextBody(body, undefined, ctx, container, options);
  if (abort) controller.abort();
  return {
    paragraph: container.firstElementChild as HTMLElement,
    ready: Promise.allSettled(ctx.asyncTasks),
  };
}

describe('mixed-size percentage line cells', () => {
  it.each(['noAutofit', 'spAutoFit', 'normAutofit', 'normAutofit fontScale="100000"'])(
    'normalizes each run without a paragraph-sized strut in %s',
    async (fit) => {
      const { paragraph, ready } = render(fixture({ fit }));
      expect(paragraph.style.fontSize).toBe('24pt');
      await ready;
      expect(paragraph.style.fontSize).toBe('0px');
      expect(paragraph.style.lineHeight).toBe('0');
      const [large, body, br, last] = [...paragraph.children] as HTMLElement[];
      expect(large.style.fontSize).toBe('24pt');
      expect(body.style.fontSize).toBe('20pt');
      expect(large.style.fontWeight).toBe('bold');
      expect(body.style.fontWeight).toBe('normal');
      expect(parseFloat(large.style.lineHeight)).toBeCloseTo(42.24);
      expect(parseFloat(body.style.lineHeight)).toBeCloseTo(35.2);
      expect(large.style.verticalAlign).toBe(large.style.top);
      expect(body.style.verticalAlign).toBe(body.style.top);
      expect(parseFloat(large.style.top)).toBeCloseTo(0.56);
      expect(parseFloat(body.style.top)).toBeCloseTo(-0.2);
      expect(br.querySelector('br')).not.toBeNull();
      expect(last.style.lineHeight).toBe(body.style.lineHeight);
    },
  );

  it('keeps a later larger run on its own line without enlarging preceding lines', async () => {
    const body = fixture();
    const [large, small, br, last] = body.paragraphs[0].runs;
    body.paragraphs[0].runs = [small, br, large, last];
    const { paragraph, ready } = render(body);
    await ready;
    const spans = [...paragraph.children] as HTMLElement[];
    expect(paragraph.style.fontSize).toBe('0px');
    expect(parseFloat(spans[0].style.lineHeight)).toBeCloseTo(35.2);
    expect(parseFloat(spans[2].style.lineHeight)).toBeCloseTo(42.24);
  });

  it.each([
    { fit: 'normAutofit fontScale="90000"' },
    { spacing: '<spcPct val="100000"/>' },
    { spacing: '<spcPct val="200000"/>' },
    { spacing: '<spcPct val="0"/>' },
    { spacing: '<spcPts val="3000"/>' },
    { inherited: true },
    { bigSize: 20 },
    { bigSize: 0.5 },
  ])('preserves other fitting and spacing contracts: %j', async (settings) => {
    const { paragraph, ready } = render(fixture(settings));
    await ready;
    expect(paragraph.style.fontSize).not.toBe('0px');
  });

  it.each([{ isVerticalText: true }, { isTableText: true }])(
    'preserves the container lane: %j',
    async (options) => {
      const { paragraph, ready } = render(fixture(), options);
      await ready;
      expect(paragraph.style.fontSize).not.toBe('0px');
    },
  );

  it.each([
    { abort: true },
    { canvas: false },
    { invalid: true },
    { embedded: true },
    { override: true },
  ])('does not partially update layout without valid live metrics: %j', async (settings) => {
    const { paragraph, ready } = render(fixture(), {}, settings);
    await ready;
    expect(paragraph.style.fontSize).not.toBe('0px');
    expect((paragraph.firstElementChild as HTMLElement).style.verticalAlign).toBe('');
  });

  it.each([
    'family',
    'baseline',
    'symbol',
    'math',
    'CJK',
    'RTL',
    'trailingBreak',
    'highlight',
    'bullet',
    'zero',
  ])('preserves unverified %s semantics', async (kind) => {
    const body = fixture();
    const r = body.paragraphs[0].runs[1];
    const props: Record<string, string> = {
      family: '<rPr sz="2000"><latin typeface="Calibri"/></rPr>',
      baseline: '<rPr sz="2000" baseline="10000"/>',
      symbol: '<rPr sz="2000"><sym typeface="Wingdings"/></rPr>',
      highlight: '<rPr sz="2000"><highlight><srgbClr val="00FFFF"/></highlight></rPr>',
      zero: '<rPr sz="0"/>',
    };
    if (props[kind]) r.properties = xmlNode(props[kind]);
    if (kind === 'CJK') r.text = '字体';
    if (kind === 'math')
      r.math = {
        display: 'inline',
        body: { kind: 'row', children: [{ kind: 'text', text: 'x' }] },
      };
    if (kind === 'trailingBreak') body.paragraphs[0].runs.push({ text: '\n' });
    if (kind === 'RTL' || kind === 'bullet')
      body.paragraphs[0].properties = xmlNode(
        `<pPr ${kind === 'RTL' ? 'rtl="1"' : ''}><lnSpc><spcPct val="110000"/></lnSpc>${kind === 'bullet' ? '<buChar char="•"/>' : '<buNone/>'}<defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>`,
      );
    const { paragraph, ready } = render(body);
    await ready;
    expect(paragraph.style.fontSize).not.toBe('0px');
  });
});

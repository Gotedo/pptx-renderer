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
  size = 20,
} = {}): TextBody {
  const line = `<lnSpc>${spacing}</lnSpc>`;
  return {
    bodyProperties: xmlNode(`<bodyPr><${fit}/></bodyPr>`),
    listStyle: inherited ? xmlNode(`<lstStyle><lvl1pPr>${line}</lvl1pPr></lstStyle>`) : undefined,
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          `<pPr>${inherited ? '' : line}<buNone/><defRPr sz="${size * 100}"><latin typeface="Arial"/></defRPr></pPr>`,
        ),
        runs: [
          { text: 'AgQp ', properties: xmlNode('<rPr b="1"/>') },
          { text: 'regular', properties: xmlNode('<rPr b="0"/>') },
        ],
      },
    ],
  };
}

function render(
  body = fixture(),
  options: RenderTextBodyOptions = {},
  {
    differentMetrics = false,
    abort = false,
    canvas = true,
    embedded = false,
    override = false,
    masterInheritance = false,
  } = {},
) {
  const metrics = {
    font: '',
    measureText() {
      return {
        fontBoundingBoxAscent: differentMetrics && !this.font.includes('bold') ? 24 : 20,
        fontBoundingBoxDescent: 6,
      };
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas ? (metrics as unknown as CanvasRenderingContext2D) : null,
  );
  const ctx = createMockRenderContext();
  if (masterInheritance) {
    ctx.master.textStyles.otherStyle = body.listStyle;
    body = { ...body, listStyle: undefined };
  }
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
    ready: Promise.all(ctx.asyncTasks),
  };
}

describe('native explicit percentage line cell', () => {
  it('uses the native 110% line cell and baseline with mixed regular and bold runs', async () => {
    const { paragraph, ready } = render();
    await ready;
    expect(paragraph.style.lineHeight).toBe('1.32');
    expect(paragraph.style.fontFamily).toContain('Arial');
    const [bold, regular] = [...paragraph.children] as HTMLElement[];
    expect(bold.style.fontWeight).toBe('bold');
    expect(regular.style.fontWeight).toBe('normal');
    expect(parseFloat(bold.style.top)).toBeCloseTo(1.8);
    expect(regular.style.top).toBe(bold.style.top);
  });

  it.each(['spAutoFit', 'normAutofit'])(
    'preserves the native cell with unscaled %s',
    async (fit) => {
      const { paragraph, ready } = render(fixture({ fit }));
      await ready;
      expect(paragraph.style.lineHeight).toBe('1.32');
      expect((paragraph.firstElementChild as HTMLElement).style.top).not.toBe('');
    },
  );

  it('applies line-spacing reduction without shrinking glyphs', async () => {
    const { paragraph, ready } = render(fixture({ fit: 'normAutofit lnSpcReduction="3000"' }));
    await ready;
    expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(1.284);
  });

  it.each([
    { fit: 'normAutofit fontScale="150000"' },
    { spacing: '<spcPct val="100000"/>' },
    { spacing: '<spcPct val="200000"/>' },
    { spacing: '<spcPct val="0"/>' },
    { spacing: '<spcPts val="3000"/>' },
    { size: 0 },
    { size: 0.5 },
  ])('retains other spacing and fitting semantics: %j', async (settings) => {
    const { paragraph, ready } = render(fixture(settings));
    await ready;
    expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
  });

  it.each([
    ['noAutofit', false],
    ['spAutoFit', false],
    ['normAutofit', false],
    ['noAutofit', true],
    ['spAutoFit', true],
    ['normAutofit', true],
  ] as const)(
    'uses the same native cell for inherited spacing in %s, master=%s',
    async (fit, masterInheritance) => {
      const direct = render(fixture({ fit, spacing: '<spcPct val="119000"/>' }));
      await direct.ready;
      const inherited = render(
        fixture({ fit, inherited: true, spacing: '<spcPct val="119000"/>' }),
        {},
        { masterInheritance },
      );
      await inherited.ready;
      expect(inherited.paragraph.style.cssText).toBe(direct.paragraph.style.cssText);
      expect(
        [...inherited.paragraph.children].map((e) => (e as HTMLElement).style.cssText),
      ).toEqual([...direct.paragraph.children].map((e) => (e as HTMLElement).style.cssText));
      expect(inherited.paragraph.style.fontFamily).toContain('Arial');
      expect(parseFloat(inherited.paragraph.style.lineHeight)).toBeCloseTo(1.428);
    },
  );

  it.each(['<spcPct val="100000"/>', '<spcPts val="3000"/>', '<spcPct val="0"/>'])(
    'preserves a direct override of inherited percentage spacing: %s',
    async (spacing) => {
      const body = fixture({ inherited: true });
      body.paragraphs[0].properties = xmlNode(
        `<pPr><lnSpc>${spacing}</lnSpc><buNone/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>`,
      );
      const { paragraph, ready } = render(body);
      await ready;
      expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
    },
  );

  it.each(['spAutoFit', 'normAutofit'])(
    'keeps highlighted text in its current %s lane',
    async (fit) => {
      const body = fixture({ fit });
      body.paragraphs[0].runs[0].properties = xmlNode(
        '<rPr b="1"><highlight><srgbClr val="00FFFF"/></highlight></rPr>',
      );
      const { paragraph, ready } = render(body);
      await ready;
      expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
    },
  );

  it.each([{ isVerticalText: true }, { isTableText: true }])(
    'retains the container lane: %j',
    async (options) => {
      const { paragraph, ready } = render(fixture(), options);
      await ready;
      expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
    },
  );

  it.each([
    { differentMetrics: true },
    { abort: true },
    { canvas: false },
    { embedded: true },
    { override: true },
  ])(
    'does not mutate layout before valid font metrics and lifecycle checks: %j',
    async (settings) => {
      const { paragraph, ready } = render(fixture(), {}, settings);
      await ready;
      expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
    },
  );

  it('delegates mixed sizes to per-run line cells while preserving glyph sizes', async () => {
    const body = fixture();
    body.paragraphs[0].runs[1].properties = xmlNode('<rPr sz="2400"/>');
    const { paragraph, ready } = render(body);
    await ready;
    expect(paragraph.style.fontSize).toBe('0px');
    expect((paragraph.firstElementChild as HTMLElement).style.fontSize).toBe('20pt');
    expect((paragraph.lastElementChild as HTMLElement).style.fontSize).toBe('24pt');
  });

  it.each(['family', 'baseline', 'symbol', 'math', 'CJK', 'trailingBreak'])(
    'preserves unverified mixed %s content',
    async (kind) => {
      const body = fixture();
      const run = body.paragraphs[0].runs[1];
      const properties: Record<string, string> = {
        size: '<rPr sz="2400"/>',
        family: '<rPr><latin typeface="Calibri"/></rPr>',
        baseline: '<rPr baseline="10000"/>',
        symbol: '<rPr><sym typeface="Wingdings"/></rPr>',
      };
      if (properties[kind]) run.properties = xmlNode(properties[kind]);
      if (kind === 'CJK') run.text = '字体';
      if (kind === 'math')
        run.math = {
          display: 'inline',
          body: { kind: 'row', children: [{ kind: 'text', text: 'x' }] },
        };
      if (kind === 'trailingBreak') {
        body.paragraphs[0].runs.push({ text: '\n' });
        body.paragraphs[0].endParaRPr = xmlNode('<endParaRPr sz="1200"/>');
      }
      const { paragraph, ready } = render(body);
      await ready;
      expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
    },
  );
});

describe('retained terminal line in explicit percentage paragraphs', () => {
  it.each(['noAutofit', 'spAutoFit', 'normAutofit'])(
    'normalizes an inherited or matching terminal cell in %s',
    async (fit) => {
      for (const explicit of [false, true]) {
        const body = fixture({ fit });
        body.paragraphs[0].runs.push({ text: '\n' });
        if (explicit)
          body.paragraphs[0].endParaRPr = xmlNode(
            '<endParaRPr sz="2000" i="1"><latin typeface="Arial"/></endParaRPr>',
          );
        const { paragraph, ready } = render(body);
        await ready;
        expect(paragraph.style.lineHeight).toBe('1.32');
        const [first] = [...paragraph.children] as HTMLElement[];
        const spacer = paragraph.lastElementChild as HTMLElement;
        expect(spacer.textContent).toBe('\u200B');
        expect(spacer.style.fontSize).toBe('20pt');
        expect(spacer.style.top).toBe(first.style.top);
        expect(parseFloat(spacer.style.top)).toBeCloseTo(1.8);
        expect(spacer.style.fontWeight).toBe('normal');
        expect(spacer.style.fontStyle).toBe(explicit ? 'italic' : 'normal');
        expect(paragraph.querySelector('br')).not.toBeNull();
      }
    },
  );
  it.each([
    '<endParaRPr sz="1200"/>',
    '<endParaRPr><latin typeface="Calibri"/></endParaRPr>',
    '<endParaRPr baseline="10000"/>',
    '<endParaRPr><highlight><srgbClr val="FFFF00"/></highlight></endParaRPr>',
    '<endParaRPr><sym typeface="Wingdings"/></endParaRPr>',
  ])('retains a terminal style with different semantics: %s', async (end) => {
    const body = fixture();
    body.paragraphs[0].runs.push({ text: '\n' });
    body.paragraphs[0].endParaRPr = xmlNode(end);
    const { paragraph, ready } = render(body);
    await ready;
    expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
    expect((paragraph.lastElementChild as HTMLElement).style.top).toBe('');
  });
});

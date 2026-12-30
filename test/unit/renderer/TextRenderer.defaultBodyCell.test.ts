import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTextBody, type RenderTextBodyOptions } from '../../../src/renderer/TextRenderer';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';
import type { PlaceholderInfo } from '../../../src/model/nodes/BaseNode';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

afterEach(() => vi.restoreAllMocks());

function fixture({
  fit = 'noAutofit',
  spacing = '',
  bullet = '<buNone/>',
  inherited = false,
} = {}): TextBody {
  const line = spacing && `<lnSpc>${spacing}</lnSpc>`;
  return {
    bodyProperties: xmlNode(`<bodyPr><${fit}/></bodyPr>`),
    listStyle: inherited ? xmlNode(`<lstStyle><lvl1pPr>${line}</lvl1pPr></lstStyle>`) : undefined,
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          `<pPr marL="285750" indent="-285750">${inherited ? '' : line}<buFont typeface="Arial"/>${bullet}<defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>`,
        ),
        runs: [
          { text: 'AgQp ', properties: xmlNode('<rPr b="1"/>') },
          { text: 'regular', properties: xmlNode('<rPr b="0"/>') },
        ],
      },
    ],
  };
}

async function render(
  body = fixture(),
  options: RenderTextBodyOptions = {},
  {
    abort = false,
    canvas = true,
    embedded = false,
    override = false,
    asymmetric = false,
    differentMetrics = false,
    placeholder = undefined as PlaceholderInfo | undefined,
  } = {},
) {
  const metrics = {
    font: '',
    measureText() {
      return {
        fontBoundingBoxAscent:
          differentMetrics && !this.font.includes('bold') ? 25 : asymmetric ? 26 : 24,
        fontBoundingBoxDescent: asymmetric ? 7 : 6,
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
  renderTextBody(body, placeholder, ctx, container, options);
  if (abort) controller.abort();
  await Promise.all(ctx.asyncTasks);
  const paragraph = container.firstElementChild as HTMLElement;
  return {
    paragraph,
    texts: [...paragraph.children].filter(
      (e) => e.textContent === 'AgQp ' || e.textContent === 'regular',
    ) as HTMLElement[],
  };
}

describe('native default body paragraph cell', () => {
  it.each(['noAutofit', 'spAutoFit', 'normAutofit'])(
    'owns the source strut and native baseline in unscaled %s',
    async (fit) => {
      const { paragraph, texts } = await render(fixture({ fit }));
      expect(paragraph.style.lineHeight).toBe('1.2');
      expect(paragraph.style.fontFamily).toContain('Arial');
      expect(texts[0].style.fontWeight).toBe('bold');
      expect(texts[1].style.fontWeight).toBe('normal');
      expect(parseFloat(texts[0].style.top)).toBeCloseTo(0.6);
      expect(texts[1].style.top).toBe(texts[0].style.top);
    },
  );

  it('bounds the baseline by the source font ascent proportion', async () => {
    const { texts } = await render(fixture(), {}, { asymmetric: true });
    expect(parseFloat(texts[0].style.top)).toBeCloseTo((32 * 26) / 33 - 25.5);
  });

  it('preserves the regular circle marker while body text uses a bold strut', async () => {
    const { paragraph } = await render(fixture({ bullet: '<buChar char="•"/>' }));
    const marker = paragraph.firstElementChild as HTMLElement;
    expect(marker.style.fontWeight).toBe('normal');
    expect(parseFloat(marker.style.top)).toBeCloseTo(0.6);
  });

  it('keeps the centered SVG marker at the text baseline without expanding its zero-height gutter', async () => {
    const body = fixture({ bullet: '<buChar char="•"/>' });
    body.paragraphs[0].properties = xmlNode(
      '<pPr algn="ctr" marL="285750" indent="-285750"><buFont typeface="Arial"/><buChar char="•"/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>',
    );
    const { paragraph } = await render(body);
    const marker = paragraph.firstElementChild as HTMLElement;
    expect(marker.querySelector('svg')).not.toBeNull();
    expect(marker.style.height).toBe('0px');
    expect(marker.style.lineHeight).toBe('0');
    expect(parseFloat(marker.style.top)).toBeCloseTo(0.6);
  });

  it('keeps numbered-list baseline ownership on the existing path', async () => {
    const { paragraph, texts } = await render(
      fixture({ bullet: '<buAutoNum type="arabicParenR"/>' }),
    );
    expect((paragraph.firstElementChild as HTMLElement).style.fontWeight).toBe('bold');
    expect(texts[0].style.top).toBe('');
  });

  it.each([
    { fit: 'normAutofit fontScale="90000"' },
    { fit: 'normAutofit lnSpcReduction="10000"' },
    { spacing: '<spcPct val="100000"/>' },
    { spacing: '<spcPct val="0"/>' },
    { spacing: '<spcPts val="3000"/>' },
    { inherited: true, spacing: '<spcPct val="100000"/>' },
  ])('retains explicit, inherited and shrinking line semantics: %j', async (settings) => {
    const { paragraph } = await render(fixture(settings));
    expect(paragraph.style.lineHeight).not.toBe('1.2');
  });

  it.each(['title', 'ctrTitle', 'subTitle', 'sldNum', 'dt', 'ftr'])(
    'retains the separate %s placeholder lane',
    async (type) => {
      const { texts } = await render(fixture(), {}, { placeholder: { type } });
      expect(texts[0].style.top).toBe('');
    },
  );

  it.each([{ isVerticalText: true }, { isTableText: true }, { compactSingleLineSpacing: true }])(
    'preserves the container contract: %j',
    async (options) => {
      const { paragraph } = await render(fixture(), options);
      expect(paragraph.style.lineHeight).not.toBe('1.2');
    },
  );

  it.each([
    { abort: true },
    { canvas: false },
    { embedded: true },
    { override: true },
    { differentMetrics: true },
  ])('waits for valid live font metrics: %j', async (settings) => {
    const { paragraph } = await render(fixture(), {}, settings);
    expect(paragraph.style.lineHeight).not.toBe('1.2');
  });

  it.each(['size', 'family', 'baseline', 'symbol', 'math', 'CJK', 'trailingBreak', 'RTL'])(
    'retains unverified mixed %s content',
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
      if (kind === 'trailingBreak') run.text = '\n';
      if (kind === 'RTL')
        body.paragraphs[0].properties = xmlNode(
          '<pPr rtl="1"><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>',
        );
      if (kind === 'math')
        run.math = {
          display: 'inline',
          body: { kind: 'row', children: [{ kind: 'text', text: 'x' }] },
        };
      const { paragraph } = await render(body);
      expect(paragraph.style.lineHeight).not.toBe('1.2');
    },
  );
});

describe('authored single spacing in multiple body paragraphs', () => {
  it.each(['noAutofit', 'spAutoFit', 'normAutofit'])(
    'uses native single-line cells in %s',
    async (fit) => {
      for (const inherited of [false, true]) {
        const body = fixture({ fit, spacing: '<spcPct val="100000"/>', inherited });
        body.paragraphs.push({ ...body.paragraphs[0] });
        const { paragraph } = await render(body);
        expect(paragraph.style.lineHeight).toBe('1.2');
        expect(paragraph.style.fontFamily).toContain('Arial');
        expect(parseFloat((paragraph.firstElementChild as HTMLElement).style.top)).toBeCloseTo(0.6);
      }
    },
  );
  it('preserves a single paragraph with authored 100% spacing', async () => {
    const { paragraph } = await render(fixture({ spacing: '<spcPct val="100000"/>' }));
    expect(paragraph.style.lineHeight).not.toBe('1.2');
    expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
  });
  it('preserves absolute single-point spacing across multiple paragraphs', async () => {
    const body = fixture({ spacing: '<spcPts val="100"/>' });
    body.paragraphs.push({ ...body.paragraphs[0] });
    const { paragraph } = await render(body);
    expect(paragraph.style.lineHeight).not.toBe('1.2');
    expect((paragraph.firstElementChild as HTMLElement).style.top).toBe('');
  });
});

describe('unscaled body line reduction', () => {
  it.each([
    { spacing: '', reduction: 5000, line: 1.14, shift: -0.2 },
    { spacing: '', reduction: 10000, line: 1.08, shift: -1 },
    { spacing: '<spcPct val="100000"/>', reduction: 10000, line: 1.08, shift: -1 },
    { spacing: '<spcPct val="110000"/>', reduction: 10000, line: 1.2, shift: 0.6 },
  ])(
    'preserves glyph sizes and reduces the cell: %j',
    async ({ spacing, reduction, line, shift }) => {
      for (const inherited of [false, true]) {
        const { paragraph, texts } = await render(
          fixture({
            fit: `normAutofit fontScale="100000" lnSpcReduction="${reduction}"`,
            spacing,
            inherited,
          }),
        );
        expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(line);
        expect(texts[0].style.fontSize).toBe('20pt');
        expect(texts[1].style.fontSize).toBe('20pt');
        expect(parseFloat(texts[0].style.top)).toBeCloseTo(shift);
        expect(texts[0].style.top).toBe(texts[1].style.top);
      }
    },
  );
  it('keeps a reduced circle marker on the text baseline', async () => {
    const { paragraph, texts } = await render(
      fixture({ fit: 'normAutofit lnSpcReduction="10000"', bullet: '<buChar char="•"/>' }),
    );
    const marker = paragraph.firstElementChild as HTMLElement;
    expect(marker.style.fontWeight).toBe('normal');
    expect(marker.style.top).toBe(texts[0].style.top);
    expect(parseFloat(marker.style.top)).toBeCloseTo(-1);
  });
  it.each(['20000', '50000'])('preserves unverified reduction %s', async (reduction) => {
    const { texts } = await render(fixture({ fit: `normAutofit lnSpcReduction="${reduction}"` }));
    expect(texts[0].style.top).toBe('');
  });
  it('keeps highlighted reduced text on its existing paint path', async () => {
    const body = fixture({ fit: 'normAutofit lnSpcReduction="10000"' });
    body.paragraphs[0].runs[0].properties = xmlNode(
      '<rPr b="1"><highlight><srgbClr val="FFFF00"/></highlight></rPr>',
    );
    const { texts } = await render(body);
    expect(texts[0].style.top).toBe('');
  });
});

describe('authored single spacing in a physically multiline paragraph', () => {
  it.each(['noAutofit', 'spAutoFit', 'normAutofit'])(
    'uses native line cells for soft breaks in %s',
    async (fit) => {
      for (const inherited of [false, true]) {
        const body = fixture({ fit, spacing: '<spcPct val="100000"/>', inherited });
        body.paragraphs[0].runs.splice(1, 0, { text: '\n' });
        const { paragraph, texts } = await render(body);
        expect(paragraph.style.lineHeight).toBe('1.2');
        expect(texts[0].style.top).toBe(texts[1].style.top);
        expect(parseFloat(texts[0].style.top)).toBeCloseTo(0.6);
      }
    },
  );

  it('retains authored 100% when physical wrapping cannot be measured', async () => {
    const { paragraph, texts } = await render(fixture({ spacing: '<spcPct val="100000"/>' }));
    expect(paragraph.style.lineHeight).not.toBe('1.2');
    expect(texts[0].style.top).toBe('');
  });
});

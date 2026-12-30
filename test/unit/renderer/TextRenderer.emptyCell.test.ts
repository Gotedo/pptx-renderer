import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTextBody, type RenderTextBodyOptions } from '../../../src/renderer/TextRenderer';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

afterEach(() => vi.restoreAllMocks());

function fixture({
  fit = 'noAutofit',
  spacing = '',
  size = 12,
  run = undefined as string | undefined,
} = {}): TextBody {
  return {
    bodyProperties: xmlNode(`<bodyPr><${fit}/></bodyPr>`),
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          '<pPr><buNone/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>',
        ),
        runs: [{ text: 'Before' }],
      },
      {
        level: 0,
        properties: xmlNode(
          `<pPr>${spacing ? `<lnSpc>${spacing}</lnSpc>` : ''}<buNone/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>`,
        ),
        endParaRPr: xmlNode(
          `<endParaRPr sz="${size * 100}" b="0"><latin typeface="Arial"/></endParaRPr>`,
        ),
        runs: run === undefined ? [] : [{ text: run }],
      },
      {
        level: 0,
        properties: xmlNode(
          '<pPr><buNone/><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>',
        ),
        runs: [{ text: 'After' }],
      },
    ],
  };
}

async function render(
  body = fixture(),
  options: RenderTextBodyOptions = {},
  { abort = false, embedded = false, override = false } = {},
) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const ctx = createMockRenderContext();
  ctx.asyncTasks = [];
  ctx.configuredFontsReady = Promise.resolve();
  if (embedded) ctx.usedEmbeddedFontFamilies = new Set(['Arial']);
  if (override) ctx.fontLineHeightUnit = () => 1.6;
  const controller = new AbortController();
  ctx.signal = controller.signal;
  const container = document.createElement('div');
  renderTextBody(body, undefined, ctx, container, options);
  if (abort) controller.abort();
  await Promise.all(ctx.asyncTasks);
  return container.children[1] as HTMLElement;
}

describe('empty paragraph line cells', () => {
  it.each(['noAutofit', 'spAutoFit', 'normAutofit'])(
    'uses endParaRPr size with the native cell in %s',
    async (fit) => {
      for (const size of [12, 20]) {
        const paragraph = await render(fixture({ fit, size }));
        expect(paragraph.style.fontSize).toBe(`${size}pt`);
        expect(paragraph.style.lineHeight).toBe('1.2');
        expect(paragraph.style.fontFamily).toContain('Arial');
        expect(paragraph.style.fontWeight).toBe('normal');
        expect(paragraph.querySelectorAll('br')).toHaveLength(1);
      }
    },
  );
  it.each([
    { spacing: '<spcPct val="100000"/>', fit: 'noAutofit', line: 1.2 },
    { spacing: '<spcPct val="110000"/>', fit: 'noAutofit', line: 1.32 },
    { spacing: '', fit: 'normAutofit lnSpcReduction="10000"', line: 1.08 },
    { spacing: '<spcPct val="110000"/>', fit: 'normAutofit lnSpcReduction="10000"', line: 1.2 },
  ])('uses authored percentage spacing and reduction: %j', async ({ spacing, fit, line }) => {
    const paragraph = await render(fixture({ spacing, fit }));
    expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(line);
  });
  it('uses the quantized end style for a shrinking empty paragraph', async () => {
    const paragraph = await render(fixture({ fit: 'normAutofit fontScale="90000"', size: 12 }));
    expect(paragraph.style.fontSize).toBe('11pt');
    expect(paragraph.style.lineHeight).toBe('1.2');
  });
  it('preserves an empty run as an empty paragraph', async () => {
    expect((await render(fixture({ run: '' }))).style.lineHeight).toBe('1.2');
  });
  it.each([' ', '\t', '\n'])('preserves nonempty whitespace run semantics: %j', async (run) => {
    expect((await render(fixture({ run }))).style.lineHeight).not.toBe('1.2');
  });
  it.each([
    { fit: 'normAutofit fontScale="150000"' },
    { fit: 'normAutofit lnSpcReduction="20000"' },
    { spacing: '<spcPts val="3000"/>' },
    { spacing: '<spcPct val="0"/>' },
    { spacing: '<spcPct val="200000"/>' },
    { size: 0 },
  ])('retains other fitting and spacing contracts: %j', async (settings) => {
    expect((await render(fixture(settings))).style.lineHeight).not.toBe('1.2');
  });
  it.each([{ isVerticalText: true }, { isTableText: true }])(
    'retains the container contract: %j',
    async (options) => {
      expect((await render(fixture(), options)).style.lineHeight).not.toBe('1.2');
    },
  );
  it.each([{ abort: true }, { embedded: true }, { override: true }])(
    'respects font lifecycle and metric ownership: %j',
    async (settings) => {
      expect((await render(fixture(), {}, settings)).style.lineHeight).not.toBe('1.2');
    },
  );
  it.each(['baseline', 'highlight', 'symbol', 'math', 'RTL'])(
    'retains unverified %s semantics',
    async (kind) => {
      const body = fixture();
      const p = body.paragraphs[1];
      if (kind === 'baseline') p.endParaRPr = xmlNode('<endParaRPr sz="1200" baseline="10000"/>');
      if (kind === 'highlight')
        p.endParaRPr = xmlNode(
          '<endParaRPr sz="1200"><highlight><srgbClr val="FFFF00"/></highlight></endParaRPr>',
        );
      if (kind === 'symbol')
        p.endParaRPr = xmlNode('<endParaRPr sz="1200"><sym typeface="Wingdings"/></endParaRPr>');
      if (kind === 'math')
        p.runs = [
          {
            text: '',
            math: {
              display: 'inline',
              body: { kind: 'row', children: [{ kind: 'text', text: 'x' }] },
            },
          },
        ];
      if (kind === 'RTL')
        p.properties = xmlNode(
          '<pPr rtl="1"><defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>',
        );
      expect((await render(body)).style.lineHeight).not.toBe('1.2');
    },
  );
});

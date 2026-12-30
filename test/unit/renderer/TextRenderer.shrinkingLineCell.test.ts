import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTextBody, type RenderTextBodyOptions } from '../../../src/renderer/TextRenderer';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';
import type { PlaceholderInfo } from '../../../src/model/nodes/BaseNode';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

afterEach(() => vi.restoreAllMocks());
function fixture({
  size = 28,
  scale = 55000,
  spacing = 107000,
  reduction = 20000,
  bullet = '<buNone/>',
  inherited = false,
} = {}): TextBody {
  const line = `<lnSpc><spcPct val="${spacing}"/></lnSpc>`;
  return {
    bodyProperties: xmlNode(
      `<bodyPr><normAutofit fontScale="${scale}" lnSpcReduction="${reduction}"/></bodyPr>`,
    ),
    listStyle: inherited ? xmlNode(`<lstStyle><lvl1pPr>${line}</lvl1pPr></lstStyle>`) : undefined,
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          `<pPr marL="238125" indent="-238125">${inherited ? '' : line}<buFont typeface="Arial"/>${bullet}<defRPr sz="${size * 100}" b="1"><latin typeface="Arial"/></defRPr></pPr>`,
        ),
        runs: [
          { text: 'AgQp ', properties: xmlNode('<rPr b="1"/>') },
          { text: 'regular ', properties: xmlNode('<rPr b="0"/>') },
          { text: 'italic', properties: xmlNode('<rPr b="0" i="1"/>') },
          { text: '\n' },
          { text: 'Again', properties: xmlNode('<rPr b="1"/>') },
        ],
      },
    ],
  };
}
async function render(
  body = fixture(),
  options: RenderTextBodyOptions = {},
  settings: {
    abort?: boolean;
    canvas?: boolean;
    embedded?: boolean;
    override?: boolean;
    differentBounds?: boolean;
    placeholder?: PlaceholderInfo;
  } = {},
) {
  const metrics = {
    font: '',
    measureText() {
      return {
        fontBoundingBoxAscent: settings.differentBounds && this.font.includes('italic') ? 25 : 24,
        fontBoundingBoxDescent: 6,
      };
    },
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    settings.canvas === false ? null : (metrics as unknown as CanvasRenderingContext2D),
  );
  const ctx = createMockRenderContext();
  ctx.asyncTasks = [];
  ctx.configuredFontsReady = Promise.resolve();
  if (settings.embedded) ctx.usedEmbeddedFontFamilies = new Set(['Arial']);
  if (settings.override) ctx.fontLineHeightUnit = () => 1.25;
  const abort = new AbortController();
  ctx.signal = abort.signal;
  const container = document.createElement('div');
  renderTextBody(body, settings.placeholder, ctx, container, options);
  if (settings.abort) abort.abort();
  await Promise.all(ctx.asyncTasks);
  return {
    paragraph: container.firstElementChild as HTMLElement,
    runs: [...container.querySelectorAll('span')].filter((s) =>
      ['AgQp ', 'regular ', 'italic', 'Again'].includes(s.textContent ?? ''),
    ),
  };
}

describe('native shrinking paragraph cells', () => {
  for (const size of [20, 28, 35])
    for (const scale of [55000, 92500])
      for (const spacing of [100000, 107000, 110000, 150000])
        for (const reduction of [0, 20000]) {
          if ((spacing - reduction) / 100000 > 1.5) continue;
          it(`quantizes the strut and line advance: ${size}, ${scale}, ${spacing}, ${reduction}`, async () => {
            for (const inherited of [false, true]) {
              const { paragraph, runs } = await render(
                fixture({ size, scale, spacing, reduction, inherited }),
              );
              expect(paragraph.style.fontSize).toBe(`${Math.round((size * scale) / 100000)}pt`);
              expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(
                (1.2 * (spacing - reduction)) / 100000,
              );
              expect(paragraph.style.fontFamily).toContain('Arial');
              expect(paragraph.style.fontWeight).toBe('bold');
              expect(runs[0].style.top).not.toBe('');
              expect(runs[1].style.fontWeight).toBe('normal');
              expect(runs[2].style.fontStyle).toBe('italic');
              expect(runs.every((r) => r.style.top === runs[0].style.top)).toBe(true);
            }
          });
        }
  it('uses reduced default leading below single spacing', async () => {
    const { paragraph, runs } = await render(
      fixture({ size: 35, scale: 92500, spacing: 110000, reduction: 20000 }),
    );
    expect(paragraph.style.fontSize).toBe('32pt');
    expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(1.08);
    expect(parseFloat(runs[0].style.top)).toBeCloseTo(35.84 - (46.08 / 2 + 9));
  });
  it.each(['FFFF00', 'FFFFFF'])(
    'keeps highlighted runs on the native shrinking cell: %s',
    async (color) => {
      const body = fixture({ size: 35, scale: 92500, spacing: 110000 });
      body.paragraphs[0].runs[1].properties = xmlNode(
        `<rPr b="0"><highlight><srgbClr val="${color}"/></highlight></rPr>`,
      );
      const { paragraph, runs } = await render(body);
      expect(paragraph.style.fontSize).toBe('32pt');
      expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(1.08);
      expect(runs[0].style.top).not.toBe('');
      expect(runs[1].style.top).toBe(runs[0].style.top);
      expect(runs[1].style.backgroundColor).not.toBe('');
      expect(runs[1].style.fontWeight).toBe('normal');
    },
  );
  it.each(['•', '▶'])('keeps %s on the native baseline', async (char) => {
    const { paragraph, runs } = await render(fixture({ bullet: `<buChar char="${char}"/>` }));
    const marker = paragraph.firstElementChild as HTMLElement;
    expect(marker.style.fontWeight).toBe('normal');
    expect(marker.style.top).toBe(runs[0].style.top);
  });
  it.each([
    { abort: true },
    { canvas: false },
    { embedded: true },
    { override: true },
    { differentBounds: true },
  ])('retains font and lifecycle ownership: %j', async (settings) => {
    const { runs } = await render(fixture(), {}, settings);
    expect(runs[0].style.top).toBe('');
  });
  it.each([{ isTableText: true }, { isVerticalText: true }])(
    'retains the container contract: %j',
    async (options) => {
      const { runs } = await render(fixture(), options);
      expect(runs[0].style.top).toBe('');
    },
  );
  it.each(['title', 'ctrTitle', 'subTitle', 'ftr', 'dt', 'sldNum'])(
    'retains metadata %s',
    async (type) => {
      const { runs } = await render(fixture(), {}, { placeholder: { type } });
      expect(runs[0].style.top).toBe('');
    },
  );
  it.each(['CJK', 'symbol', 'math', 'family', 'size', 'baseline', 'RTL', 'trailing', 'numbering'])(
    'retains unverified %s content',
    async (kind) => {
      const body = fixture();
      const p = body.paragraphs[0];
      if (kind === 'CJK') p.runs[1].text = '字体';
      if (kind === 'symbol')
        p.runs[1].properties = xmlNode('<rPr><sym typeface="Wingdings"/></rPr>');
      if (kind === 'math')
        p.runs[1].math = {
          display: 'inline',
          body: { kind: 'row', children: [{ kind: 'text', text: 'x' }] },
        };
      if (kind === 'family')
        p.runs[1].properties = xmlNode('<rPr><latin typeface="Calibri"/></rPr>');
      if (kind === 'size') p.runs[1].properties = xmlNode('<rPr sz="2000"/>');
      if (kind === 'baseline') p.runs[1].properties = xmlNode('<rPr baseline="30000"/>');
      if (kind === 'RTL') p.properties = xmlNode('<pPr rtl="1"/>');
      if (kind === 'trailing') p.runs.push({ text: '\n' });
      if (kind === 'numbering')
        p.properties = xmlNode('<pPr><buAutoNum type="arabicParenR"/></pPr>');
      const { runs } = await render(body);
      expect(runs[0].style.top).toBe('');
    },
  );
  it('preserves point spacing', async () => {
    const body = fixture();
    body.paragraphs[0].properties = xmlNode('<pPr><lnSpc><spcPts val="3000"/></lnSpc></pPr>');
    const { runs } = await render(body);
    expect(runs[0].style.top).toBe('');
  });
  it('uses the empty paragraph end style at its quantized size', async () => {
    const body = fixture({ size: 35, scale: 92500, spacing: 107000 });
    body.paragraphs[0].runs = [];
    body.paragraphs[0].endParaRPr = xmlNode(
      '<endParaRPr sz="2200"><latin typeface="Arial"/></endParaRPr>',
    );
    const { paragraph } = await render(body);
    expect(paragraph.style.fontSize).toBe('20pt');
    expect(parseFloat(paragraph.style.lineHeight)).toBeCloseTo(1.044);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import type { TextBody } from '../../../src/model/nodes/ShapeNode';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

afterEach(() => vi.restoreAllMocks());

function fixture({
  fit = 'spAutoFit',
  spacing = '',
  bold = true,
  bullet = '<buAutoNum type="arabicParenR"/>',
} = {}): TextBody {
  return {
    bodyProperties: xmlNode(`<bodyPr><${fit}/></bodyPr>`),
    paragraphs: [
      {
        level: 0,
        properties: xmlNode(
          `<pPr marL="914400" indent="-914400">${spacing}<buFont typeface="Arial"/>${bullet}<defRPr sz="2000"><latin typeface="Arial"/></defRPr></pPr>`,
        ),
        runs: [{ text: 'AgQp list item', properties: xmlNode(`<rPr b="${bold ? 1 : 0}"/>`) }],
      },
    ],
  };
}

async function render(
  body = fixture(),
  {
    abort = false,
    canvas = true,
    embedded = false,
    override = false,
    vertical = false,
    table = false,
    differentMetrics = false,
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
  ctx.asyncTasks = [];
  ctx.configuredFontsReady = Promise.resolve();
  if (embedded) ctx.usedEmbeddedFontFamilies = new Set(['Arial']);
  if (override) ctx.fontLineHeightUnit = () => 1.25;
  const controller = new AbortController();
  ctx.signal = controller.signal;
  const container = document.createElement('div');
  renderTextBody(body, undefined, ctx, container, { isVerticalText: vertical, isTableText: table });
  if (abort) controller.abort();
  await Promise.all(ctx.asyncTasks);
  const paragraph = container.firstElementChild as HTMLElement;
  return {
    paragraph,
    marker: paragraph.firstElementChild as HTMLElement,
    text: paragraph.lastElementChild as HTMLElement,
  };
}

describe('default numbered-paragraph source font cell', () => {
  it.each(['noAutofit', 'spAutoFit'])(
    'owns the source font strut and keeps bold markers in %s',
    async (fit) => {
      const { paragraph, marker, text } = await render(fixture({ fit }));
      expect(paragraph.style.fontFamily).toContain('Arial');
      expect(paragraph.style.fontWeight).toBe('bold');
      expect(paragraph.style.lineHeight).toBe('1.2');
      expect(marker.textContent?.trim()).toBe('1)');
      expect(marker.style.fontWeight).toBe('bold');
      expect(marker.style.lineHeight).toBe('32px');
      expect(text.style.fontWeight).toBe('bold');
    },
  );

  it('retains explicit regular runs and markers', async () => {
    const { paragraph, marker, text } = await render(fixture({ bold: false }));
    expect(paragraph.style.fontWeight).toBe('normal');
    expect(marker.style.fontWeight).toBe('normal');
    expect(text.style.fontWeight).toBe('normal');
  });

  it.each([
    { fit: 'normAutofit' },
    { spacing: '<lnSpc><spcPct val="100000"/></lnSpc>' },
    { spacing: '<lnSpc><spcPts val="3000"/></lnSpc>' },
  ])('preserves other line and bullet semantics: %j', async (settings) => {
    const { paragraph } = await render(fixture(settings));
    expect(paragraph.style.fontFamily).toBe('');
  });

  it.each(['<buNone/>', '<buChar char="•"/>'])(
    'leaves non-numbered text to its default body cell: %s',
    async (bullet) => {
      const { paragraph, text } = await render(fixture({ bullet }));
      expect(paragraph.style.fontFamily).toContain('Arial');
      expect(paragraph.style.lineHeight).toBe('1.2');
      expect(text.style.top).not.toBe('');
    },
  );

  it.each([
    { abort: true },
    { canvas: false },
    { embedded: true },
    { override: true },
    { vertical: true },
    { table: true },
  ])('preserves lifecycle and separate font/container lanes: %j', async (settings) => {
    const { paragraph } = await render(fixture(), settings);
    expect((paragraph.firstElementChild as HTMLElement).style.lineHeight).not.toBe('32px');
  });

  it.each(['size', 'family', 'baseline', 'symbol', 'CJK', 'trailingBreak', 'variant'])(
    'retains unverified mixed %s content',
    async (kind) => {
      const body = fixture();
      const props: Record<string, string> = {
        size: '<rPr sz="2400"/>',
        family: '<rPr><latin typeface="Calibri"/></rPr>',
        baseline: '<rPr baseline="10000"/>',
        symbol: '<rPr><sym typeface="Wingdings"/></rPr>',
      };
      body.paragraphs[0].runs.push({
        text: kind === 'CJK' ? '字体' : kind === 'trailingBreak' ? '\n' : ' regular',
        properties: xmlNode(props[kind] ?? '<rPr b="0"/>'),
      });
      const { paragraph } = await render(body, { differentMetrics: kind === 'variant' });
      expect(paragraph.style.fontFamily).toBe('');
    },
  );
});

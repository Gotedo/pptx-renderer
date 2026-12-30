import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function render(
  size: number,
  scale: number,
  options: {
    inherited?: boolean;
    reset?: boolean;
    bullet?: boolean;
    baseline?: number;
    trailingBreak?: boolean;
  } = {},
) {
  const container = document.createElement('div');
  const body = xmlNode(`<bodyPr><normAutofit fontScale="${scale}"/></bodyPr>`);
  renderTextBody(
    {
      bodyProperties: options.reset
        ? xmlNode('<bodyPr><noAutofit/></bodyPr>')
        : options.inherited
          ? undefined
          : body,
      layoutBodyProperties: options.inherited || options.reset ? body : undefined,
      paragraphs: [
        {
          level: 0,
          properties: xmlNode(
            `<pPr>${options.bullet ? '<buChar char="•"/><buSzPct val="100000"/>' : '<buNone/>'}</pPr>`,
          ),
          runs: [
            {
              text: 'Ag',
              properties: xmlNode(
                `<rPr sz="${size * 100}"${options.baseline ? ` baseline="${options.baseline}"` : ''}><latin typeface="Arial"/></rPr>`,
              ),
            },
            ...(options.trailingBreak
              ? [{ text: '\n', properties: xmlNode(`<rPr sz="${size * 100}"/>`) }]
              : []),
          ],
          endParaRPr: xmlNode(`<endParaRPr sz="${size * 100}"/>`),
        },
      ],
    },
    undefined,
    createMockRenderContext(),
    container,
  );
  return container;
}

describe('shrinking normAutofit glyph point sizes', () => {
  // Separate native PowerPoint control: 55% and 92.5% x eight font sizes.
  // Quantize displayed glyphs; keep the paragraph sizing input fractional.
  it.each([
    [55, 55000, 30],
    [36, 55000, 20],
    [35, 55000, 19],
    [19, 55000, 10],
    [28, 55000, 15],
    [20, 55000, 11],
    [20.5, 55000, 11],
    [10.25, 55000, 6],
    [55, 92500, 51],
    [36, 92500, 33],
    [35, 92500, 32],
    [19, 92500, 18],
    [28, 92500, 26],
    [20, 92500, 19],
    [20.5, 92500, 19],
    [10.25, 92500, 9],
  ])('renders %spt at %s scale as %spt glyphs', (size, scale, expected) => {
    const container = render(size, scale);
    const run = [...container.querySelectorAll('span')].find((e) => e.textContent === 'Ag')!;
    expect(run.style.fontSize).toBe(`${expected}pt`);
    expect(parseFloat((container.firstElementChild as HTMLElement).style.fontSize)).toBeCloseTo(
      (size * scale) / 100000,
    );
  });
  it('applies inherited scale to glyphs', () => {
    expect(render(35, 92500, { inherited: true }).querySelector('span')?.style.fontSize).toBe(
      '32pt',
    );
  });
  it('preserves a local noAutofit reset', () => {
    expect(render(35, 92500, { reset: true }).querySelector('span')?.style.fontSize).toBe('35pt');
  });
  it.each([100000, 0, 150000])(
    'retains fractional sizing outside the shrinking lane: scale=%s',
    (scale) => {
      expect(parseFloat(render(20.5, scale).querySelector('span')!.style.fontSize)).toBeCloseTo(
        (20.5 * scale) / 100000,
      );
    },
  );
  it('retains existing sub-point sizing', () => {
    expect(render(1, 20000).querySelector('span')?.style.fontSize).toBe('0.2pt');
  });
  it('rounds the bullet while retaining the fractional paragraph end marker', () => {
    const spans = [
      ...render(36, 55000, { bullet: true, trailingBreak: true }).querySelectorAll('span'),
    ];
    expect(spans.length).toBeGreaterThanOrEqual(3);
    for (const span of spans.filter((s) => s.textContent !== '\u200B')) {
      expect(span.style.fontSize).toBe('20pt');
    }
    expect(spans.find((s) => s.textContent === '\u200B')?.style.fontSize).toBe('19.8pt');
  });
  it('retains the existing superscript sizing', () => {
    const run = [...render(36, 55000, { baseline: 30000 }).querySelectorAll('span')].find(
      (e) => e.textContent === 'Ag',
    )!;
    expect(parseFloat(run.style.fontSize)).toBeCloseTo(36 * 0.55 * 0.65);
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import * as layout from '../../../src/renderer/TableTextLayout';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

afterEach(() => vi.restoreAllMocks());

describe('table paragraph font alignment cascade', () => {
  function collect(
    paragraphAlignment?: string,
    listAlignment?: string,
    bullet = '<buNone/>',
    text = 'Example',
  ) {
    const ctx = createMockRenderContext();
    ctx.presentation.defaultTextStyle = xmlNode(
      '<defaultTextStyle><lvl1pPr fontAlgn="b"><buChar char="o"/><defRPr sz="2200"><latin typeface="Arial"/></defRPr></lvl1pPr></defaultTextStyle>',
    );
    ctx.measurementRoot = document.createElement('div');
    ctx.fontFaceMetrics = () => ({
      syntheticBold: false,
      windowsLineMetrics: { unitsPerEm: 1000, ascent: 800, descent: 200 },
      hasGlyph: () => true,
    });
    const pending: (() => void)[] = [],
      cell = document.createElement('td');
    renderTextBody(
      {
        bodyProperties: xmlNode('<bodyPr/>'),
        listStyle: listAlignment
          ? xmlNode(`<lstStyle><lvl1pPr fontAlgn="${listAlignment}"/></lstStyle>`)
          : undefined,
        paragraphs: [
          {
            level: 0,
            properties: xmlNode(
              `<pPr${paragraphAlignment ? ` fontAlgn="${paragraphAlignment}"` : ''}>${bullet}</pPr>`,
            ),
            runs: [{ text, properties: xmlNode('<rPr sz="2200"><latin typeface="Arial"/></rPr>') }],
          },
        ],
      },
      undefined,
      ctx,
      cell,
      { isTableText: true, deferTableTextLayout: (fn) => pending.push(fn) },
    );
    return { pending, ctx };
  }
  it.each([
    [undefined, undefined, 'b'],
    [undefined, 'ctr', 'ctr'],

    ['t', 'ctr', 't'],
    ['b', 't', 'b'],
    ['unknown', 'ctr', 'ctr'],
  ])('resolves paragraph=%s, list=%s to %s', (paragraph, list, expected) => {
    const spy = vi.spyOn(layout, 'alignSingleLineTableText').mockReturnValue(true);
    const { pending } = collect(paragraph, list);
    expect(pending).toHaveLength(1);
    pending[0]();
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ alignment: expected }));
  });
  it.each(['auto', 'base'])('resets inherited font alignment with %s', (mode) => {
    expect(collect(mode, 'b').pending).toHaveLength(0);
  });
  it('honors buNone after an inherited character bullet', () => {
    const spy = vi.spyOn(layout, 'alignSingleLineTableText').mockReturnValue(true);
    const { pending } = collect('ctr', 'b');
    expect(pending).toHaveLength(1);
    pending[0]();
    expect(spy).toHaveBeenCalledOnce();
  });
  it('retains character-bullet and soft-break layout', () => {
    expect(collect('ctr', undefined, '<buChar char="o"/>').pending).toHaveLength(0);
    expect(collect('ctr', undefined, '<buNone/>', 'First\nSecond').pending).toHaveLength(0);
  });
  it('does not perform late layout after disposal', () => {
    const spy = vi.spyOn(layout, 'alignSingleLineTableText').mockReturnValue(true);
    const { pending, ctx } = collect('ctr');
    const controller = new AbortController();
    ctx.signal = controller.signal;
    controller.abort();
    pending[0]();
    expect(spy).not.toHaveBeenCalled();
  });
  it.each(['font-load-failed', 'missing-glyph', 'synthetic-bold'])(
    'retains fallback layout when %s',
    (reason) => {
      const spy = vi.spyOn(layout, 'alignSingleLineTableText').mockReturnValue(true);
      const { pending, ctx } = collect('ctr');
      ctx.fontFaceMetrics = () =>
        reason === 'font-load-failed'
          ? undefined
          : {
              windowsLineMetrics: { unitsPerEm: 1000, ascent: 800, descent: 200 },
              hasGlyph: () => reason !== 'missing-glyph',
              syntheticBold: reason === 'synthetic-bold',
            };
      pending[0]();
      expect(spy).not.toHaveBeenCalled();
    },
  );
});

import { describe, expect, it } from 'vitest';
import { renderTextBody } from '../../../src/renderer/TextRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function render(text: string, properties: string, defaults?: string) {
  const container = document.createElement('div');
  renderTextBody(
    {
      paragraphs: [
        {
          level: 0,
          properties: defaults ? xmlNode(defaults) : undefined,
          runs: [{ text, properties: xmlNode(properties) }],
        },
      ],
    },
    undefined,
    createMockRenderContext(),
    container,
  );
  return container;
}

describe('DrawingML symbol font selection', () => {
  it('uses a:sym for the authored private-use arrow while retaining the Latin font', () => {
    const container = render(
      '\uf0e8',
      '<rPr><latin typeface="Arial"/><sym typeface="Wingdings"/></rPr>',
    );
    const run = container.querySelector('span')!;
    expect(run.style.fontFamily).toBe('"Arial"');
    expect(run.querySelector('span')?.style.fontFamily).toBe('"Wingdings"');
    expect(container.textContent).toBe('\uf0e8');
  });

  it('keeps surrounding Latin text, spaces and tabs outside the symbol font', () => {
    const container = render(
      'Go \uf0e8\uf0e7\t now',
      '<rPr><latin typeface="Arial"/><sym typeface="Wingdings"/></rPr>',
    );
    const symbols = [...container.querySelectorAll('span')].filter(
      (s) => s.style.fontFamily === '"Wingdings"',
    );
    expect(symbols.map((s) => s.textContent)).toEqual(['\uf0e8\uf0e7']);
    expect(container.textContent).toBe('Go \uf0e8\uf0e7 now');
    const tab = container.querySelector('[data-pptx-tab-stop]');
    expect(tab).not.toBeNull();
    expect(symbols[0].contains(tab)).toBe(false);
    expect((tab!.parentElement as HTMLElement).style.fontFamily).toBe('"Arial"');
  });

  it('inherits a:sym independently from a run Latin override', () => {
    const container = render(
      '\uf0e8',
      '<rPr><latin typeface="Arial"/></rPr>',
      '<pPr><defRPr><sym typeface="Wingdings"/></defRPr></pPr>',
    );
    expect(container.querySelector('span span')?.style.fontFamily).toBe('"Wingdings"');
  });

  it.each(['Latin text', '\ue000', '\uf100'])(
    'leaves ordinary text or unrelated private-use text unchanged: %s',
    (text) => {
      const container = render(
        text,
        '<rPr><latin typeface="Arial"/><sym typeface="Wingdings"/></rPr>',
      );
      expect(container.querySelector('span span')).toBeNull();
      expect(container.textContent).toBe(text);
    },
  );

  it('does not invent a symbol font when a:sym is absent', () => {
    const container = render('\uf0e8', '<rPr><latin typeface="Arial"/></rPr>');
    expect(container.querySelector('span span')).toBeNull();
  });
});

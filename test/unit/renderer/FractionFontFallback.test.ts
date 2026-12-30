import { describe, expect, it } from 'vitest';
import { applyFractionFontFallback } from '../../../src/renderer/FractionFontFallback';
import { createMockRenderContext } from '../helpers/mockContext';

function context(primary: boolean | undefined, fallback: boolean | undefined) {
  return createMockRenderContext({
    fontFaceMetrics: (family) => ({
      hasGlyph: () => (family === 'Cambria Math' ? fallback : primary),
    }),
  });
}
describe('provided-font fallback for precomposed fractions', () => {
  it('replaces only verified missing fractions and preserves surrounding text and links', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.textContent = 'A ⅛ + ⅓ V';
    link.style.fontWeight = 'bold';
    applyFractionFontFallback(link, 'Own Primary', context(false, true), true, false);
    expect(link.textContent).toBe('A ⅛ + ⅓ V');
    expect(link.href).toBe('https://example.com/');
    expect(link.querySelectorAll('[data-pptx-fraction-fallback]')).toHaveLength(2);
    for (const span of link.querySelectorAll<HTMLElement>('span')) {
      expect(span.style.fontFamily).toBe('"Cambria Math"');
      expect(span.style.lineHeight).toBe('0');
    }
  });
  it.each([
    [true, true],
    [undefined, true],
    [false, undefined],
    [false, false],
  ])('retains primary=%s fallback=%s', (primary, fallback) => {
    const span = document.createElement('span');
    span.textContent = 'A ⅛ V';
    applyFractionFontFallback(span, 'Own Primary', context(primary, fallback), false, false);
    expect(span.childElementCount).toBe(0);
    expect(span.textContent).toBe('A ⅛ V');
  });
  it('checks actual characters instead of replacing every glyph in the Number Forms block', () => {
    const span = document.createElement('span');
    span.textContent = '⅛ Ⅰ ¼';
    const ctx = createMockRenderContext({
      fontFaceMetrics: (family) => ({ hasGlyph: (cp) => family === 'Cambria Math' || cp === 0xbc }),
    });
    applyFractionFontFallback(span, 'Primary', ctx, false, false);
    expect([...span.querySelectorAll('span')].map((s) => s.textContent)).toEqual(['⅛']);
    expect(span.textContent).toBe('⅛ Ⅰ ¼');
  });
  it.each(['⅛\u0301', '⅛\ufe0f', '⅛\u200dA'])('preserves unverified clusters: %s', (text) => {
    const span = document.createElement('span');
    span.textContent = text;
    applyFractionFontFallback(span, 'Primary', context(false, true), false, false);
    expect(span.childElementCount).toBe(0);
    expect(span.textContent).toBe(text);
  });
});

import { describe, expect, it } from 'vitest';
import {
  applyFractionFontFallback,
  applyMusicalSymbolFontFallback,
} from '../../../src/renderer/FractionFontFallback';
import { createMockRenderContext } from '../helpers/mockContext';

function context(
  primary: boolean | undefined,
  fallback: boolean | undefined,
  fallbackFamily = 'Cambria Math',
) {
  return createMockRenderContext({
    fontFaceMetrics: (family) => ({
      hasGlyph: () => (family === fallbackFamily ? fallback : primary),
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

describe('provided-font fallback for musical symbols', () => {
  const ctx = (primary: boolean | undefined, fallback: boolean | undefined) =>
    context(primary, fallback, 'Sans Serif Collection');
  it('wraps only proved missing musical scalars and keeps inline styles and links', () => {
    const link = document.createElement('a');
    link.href = 'https://example.com';
    link.innerHTML = '<span style="color:red">A 𝄋</span> (𝄌) V ⅛ 😀';
    applyMusicalSymbolFontFallback(link, 'Primary', ctx(false, true), false, false);
    expect(link.textContent).toBe('A 𝄋 (𝄌) V ⅛ 😀');
    expect(link.href).toBe('https://example.com/');
    const spans = [...link.querySelectorAll<HTMLElement>('[data-pptx-music-fallback]')];
    expect(spans.map((s) => s.textContent)).toEqual(['𝄋', '𝄌']);
    expect(spans[0].parentElement!.style.color).toBe('red');
    for (const s of spans) {
      expect(s.style.fontFamily).toBe('"Sans Serif Collection"');
      expect(s.style.lineHeight).toBe('0');
    }
  });
  it.each([
    [true, true],
    [undefined, true],
    [false, undefined],
    [false, false],
  ])('keeps primary=%s fallback=%s', (primary, fallback) => {
    const span = document.createElement('span');
    span.textContent = 'A (𝄋)';
    applyMusicalSymbolFontFallback(span, 'Primary', ctx(primary, fallback), false, false);
    expect(span.childElementCount).toBe(0);
    expect(span.textContent).toBe('A (𝄋)');
  });
  it.each(['𝄋\u0301', '𝄋\ufe0f', '𝄋\u200dA', '𝄞\u{1d165}'])(
    'preserves an unverified cluster: %s',
    (text) => {
      const span = document.createElement('span');
      span.textContent = text;
      applyMusicalSymbolFontFallback(span, 'Primary', ctx(false, true), false, false);
      expect(span.childElementCount).toBe(0);
      expect(span.textContent).toBe(text);
    },
  );
});

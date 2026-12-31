import type { RenderContext } from './RenderContext';
import { cssFontFamilyStack } from './fontResolver';

const FRACTION = /[\u00bc-\u00be\u2150-\u215f\u2189]/u;
const MUSIC = /[\u{1d100}-\u{1d1ff}]/u;

/** Keep a supplied primary face's glyphs; use Office's math face only for proved gaps. */
export function applyFractionFontFallback(
  element: HTMLElement,
  primaryFamily: string,
  ctx: RenderContext,
  bold: boolean,
  italic: boolean,
): void {
  applyProvidedFallback(
    element,
    primaryFamily,
    ctx,
    bold,
    italic,
    FRACTION,
    'Cambria Math',
    'pptxFractionFallback',
  );
}

/** Isolated musical symbols use Office's supplied symbol face when coverage proves a gap. */
export function applyMusicalSymbolFontFallback(
  element: HTMLElement,
  primaryFamily: string,
  ctx: RenderContext,
  bold: boolean,
  italic: boolean,
): void {
  applyProvidedFallback(
    element,
    primaryFamily,
    ctx,
    bold,
    italic,
    MUSIC,
    'Sans Serif Collection',
    'pptxMusicFallback',
  );
}

function applyProvidedFallback(
  element: HTMLElement,
  primaryFamily: string,
  ctx: RenderContext,
  bold: boolean,
  italic: boolean,
  characters: RegExp,
  fallbackFamily: string,
  marker: string,
): void {
  const text = element.textContent;
  if (!text || !characters.test(text) || /[\p{M}\p{Cf}]/u.test(text)) return;
  const primary = ctx.fontFaceMetrics?.(primaryFamily, bold, italic)?.hasGlyph;
  const fallback = ctx.fontFaceMetrics?.(fallbackFamily, bold, italic)?.hasGlyph;
  if (!primary || !fallback) return;
  const missing = (char: string) => {
    const cp = char.codePointAt(0)!;
    return characters.test(char) && primary(cp) === false && fallback(cp) === true;
  };
  if (!Array.from(text).some(missing)) return;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT),
    nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const parts: { text: string; fallback: boolean }[] = [];
    for (const char of node.data) {
      const useFallback = missing(char),
        last = parts[parts.length - 1];
      if (last?.fallback === useFallback) last.text += char;
      else parts.push({ text: char, fallback: useFallback });
    }
    if (!parts.some((part) => part.fallback)) continue;
    const fragment = document.createDocumentFragment();
    for (const part of parts) {
      if (!part.fallback) fragment.appendChild(document.createTextNode(part.text));
      else {
        const span = document.createElement('span');
        span.dataset[marker] = 'true';
        span.style.fontFamily = cssFontFamilyStack(fallbackFamily);
        // The primary run owns the line strut; fallback glyphs must not enlarge it.
        span.style.lineHeight = '0';
        span.textContent = part.text;
        fragment.appendChild(span);
      }
    }
    node.replaceWith(fragment);
  }
}

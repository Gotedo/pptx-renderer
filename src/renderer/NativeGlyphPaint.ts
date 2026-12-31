import type { NativeGlyphRun, NativeFontReference } from './NativeGlyphState';
import { resolveAnchoredTextLayout, type NativeAnchoredCell } from './AnchoredTextLayout';

interface AdvanceMeter {
  plain: CanvasRenderingContext2D;
  kerned: CanvasRenderingContext2D;
  advances: Map<number, number>;
  pairs: Map<string, number>;
}

/** Recover original integer font-unit advances at a bounded measurement size.
 * Native eighth-point cells are independent of CSS's centipixel font-size floor. */
function nativeAdvanceFace(ref: NativeFontReference, contexts: Map<string, AdvanceMeter>) {
  const key = JSON.stringify([ref.family, ref.bold, ref.italic, ref.units]);
  let meter = contexts.get(key);
  if (!meter) {
    const plain = document.createElement('canvas').getContext('2d');
    const kerned = document.createElement('canvas').getContext('2d');
    if (!plain || !kerned) return;
    plain.font =
      kerned.font = `${ref.italic ? 'italic' : 'normal'} ${ref.bold ? 'bold' : 'normal'} 64px ${JSON.stringify(ref.family)}`;
    plain.fontKerning = 'none';
    kerned.fontKerning = 'normal';
    meter = { plain, kerned, advances: new Map(), pairs: new Map() };
    contexts.set(key, meter);
  }
  const m = meter;
  const units = (cp: number): number => {
    let value = m.advances.get(cp);
    if (value === undefined) {
      value = Math.round((m.plain.measureText(String.fromCodePoint(cp)).width * ref.units) / 64);
      m.advances.set(cp, value);
    }
    return value;
  };
  return {
    advance(cp: number) {
      return Math.round((units(cp) * ref.points * 8) / ref.units) / 6;
    },
    kern(a: number, b: number) {
      const key = `${a},${b}`;
      let value = m.pairs.get(key);
      if (value === undefined) {
        value =
          Math.round((m.kerned.measureText(String.fromCodePoint(a, b)).width * ref.units) / 64) -
          units(a) -
          units(b);
        m.pairs.set(key, value);
      }
      return (value * ref.points * 4) / (3 * ref.units);
    },
  };
}

/** CoreText's ordinary filled glyphs quantize horizontal origins in slide pixels.
 * Keep the browser's line layout and baseline corrections; paint only verified
 * Latin glyphs. Outlines, decorations and complex shaping retain their DOM paint. */

const fontKeys = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontStretch',
  'fontKerning',
  'fontFeatureSettings',
  'fontVariantLigatures',
  'fontVariationSettings',
  'fontSynthesis',
  'textTransform',
  'webkitTextFillColor',
  'color',
] as const;

type PaintStyle = Record<(typeof fontKeys)[number], string>;
interface Glyph {
  text: string;
  x: number;
  baseline: number;
  rawTop: number;
  localX: number;
  nextLocalX: number;
}
interface Plan {
  node: Text;
  owner: HTMLElement;
  paragraph: HTMLElement;
  style: PaintStyle;
  glyphs: Glyph[];
  nativeWidth: number;
  originGrid: number;
}

export function paintNativeGlyphs(
  root: HTMLElement,
  slideWidth: number,
  slideHeight: number,
  runs: readonly NativeGlyphRun[],
  signal?: AbortSignal,
): number {
  if (signal?.aborted || !root.isConnected || !runs.length) return 0;
  const bounds = root.getBoundingClientRect(),
    scale = bounds.width / slideWidth;
  if (
    !(scale > 0) ||
    !Number.isFinite(scale) ||
    Math.abs(bounds.height / slideHeight - scale) > 1e-4
  )
    return 0;
  const dpr = window.devicePixelRatio || 1;
  const advanceMeters = new Map<string, AdvanceMeter>();
  const paragraphCells = new Map(runs.map((run) => [run.grid.paragraph, run.grid]));
  const plans: Plan[] = [];
  let count = 0;
  for (const { element, hasGlyph, reference, grid: cell } of runs) {
    if (!root.contains(element)) continue;
    let transformed = false;
    for (let a: HTMLElement | null = element; a; a = a.parentElement) {
      const css = getComputedStyle(a);
      if (Number(css.opacity) !== 1) transformed = true;
      if (css.transform !== 'none') {
        const m = new DOMMatrixReadOnly(css.transform);
        if (
          !m.is2D ||
          m.b ||
          m.c ||
          m.a <= 0 ||
          m.d <= 0 ||
          (a !== root && root.contains(a) && (m.a !== 1 || m.d !== 1))
        )
          transformed = true;
      }
    }
    if (transformed) continue;
    const ownStyle = getComputedStyle(element);
    if (ownStyle.textDecorationLine !== 'none') continue;
    const firstPlan = plans.length;
    let visibleNodes = 0;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (!node.data.trim()) continue;
      visibleNodes++;
      const run = node.parentElement!,
        paragraph = run.closest('div');
      if (!paragraph || !node.data.trim() || node.data.length > 8192) continue;
      if (
        cell.mode !== 'single' &&
        !cell.anchor &&
        !['flex-start', 'flow-start', 'start', 'normal'].includes(
          getComputedStyle(paragraph.parentElement!).justifyContent,
        )
      )
        continue;
      const css = getComputedStyle(run);
      if (
        css.fontFamily !== ownStyle.fontFamily ||
        css.fontSize !== ownStyle.fontSize ||
        css.fontWeight !== ownStyle.fontWeight ||
        css.fontStyle !== ownStyle.fontStyle ||
        parseFloat(css.fontSize) < 24 ||
        css.direction !== 'ltr' ||
        css.writingMode !== 'horizontal-tb' ||
        css.textShadow !== 'none' ||
        css.filter !== 'none' ||
        css.backgroundImage !== 'none' ||
        css.textDecorationLine !== 'none' ||
        parseFloat(css.webkitTextStrokeWidth) > 0 ||
        css.fontVariantCaps !== 'normal' ||
        ['justify', 'justify-all'].includes(getComputedStyle(paragraph).textAlign) ||
        css.fontFeatureSettings !== 'normal' ||
        css.fontVariationSettings !== 'normal'
      )
        continue;
      const text =
        css.textTransform === 'uppercase'
          ? node.data.toUpperCase()
          : css.textTransform === 'lowercase'
            ? node.data.toLowerCase()
            : node.data;
      if (
        text.length !== node.data.length ||
        /[^\u0020-\u024f\u2000-\u218f]/u.test(text) ||
        /[\p{Cf}\u2028\u2029]/u.test(text) ||
        (css.fontVariantLigatures !== 'none' && /ff|fi|fl/u.test(text)) ||
        [...text].some((char) => !/\s/u.test(char) && !hasGlyph(char.codePointAt(0)!))
      )
        continue;
      const style = Object.fromEntries(fontKeys.map((k) => [k, css[k]])) as PaintStyle;
      const firstRange = document.createRange();
      firstRange.setStart(node, 0);
      firstRange.setEnd(node, 1);
      const beforeProbe = firstRange.getBoundingClientRect();
      const marker = document.createElement('span');
      marker.style.cssText =
        'display:inline-block;width:0;height:0;font-size:0;line-height:0;vertical-align:baseline;padding:0;margin:0;border:0';
      node.before(marker);
      const afterProbe = firstRange.getBoundingClientRect();
      const connectedAscent = marker.getBoundingClientRect().top - afterProbe.top;
      marker.remove();
      if (
        Math.abs(beforeProbe.x - afterProbe.x) > 0.02 ||
        Math.abs(beforeProbe.y - afterProbe.y) > 0.02
      )
        continue;
      const grid = parseFloat(style.fontSize) <= 100 / 3 ? 2 : 1;
      const nativeFace = nativeAdvanceFace(reference, advanceMeters);
      if (!nativeFace) continue;
      const glyphs = [];
      let nativeX = 0,
        firstNativeX = 0,
        lineTop = -Infinity,
        previous: string | undefined;
      let nativeValid = true;
      let at = 0;
      for (const char of text) {
        const range = document.createRange();
        range.setStart(node, at);
        at += char.length;
        range.setEnd(node, at);
        const rect = range.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;
        if (Math.abs(rect.top - lineTop) > 0.1 * scale) {
          nativeX = (rect.left - bounds.left) / scale;
          firstNativeX = nativeX;
          lineTop = rect.top;
          previous = undefined;
        }
        if (previous && style.fontKerning !== 'none') {
          const adjustment = nativeFace.kern(previous.codePointAt(0)!, char.codePointAt(0)!);
          if (adjustment === undefined) {
            nativeValid = false;
            break;
          }
          nativeX += adjustment;
        }
        const advance = nativeFace.advance(char.codePointAt(0)!);
        if (advance === undefined) {
          nativeValid = false;
          break;
        }
        glyphs.push({
          text: char,
          x: bounds.left + (Math.floor(nativeX * grid + 1e-7) / grid) * scale,
          baseline: Math.round((rect.top + connectedAscent) * dpr) / dpr,
          rawTop: rect.top,
          localX: nativeX,
          nextLocalX: nativeX + advance + (parseFloat(css.letterSpacing) || 0),
        });
        nativeX += advance + (parseFloat(css.letterSpacing) || 0);
        previous = char;
      }
      if (!nativeValid) continue;
      count += glyphs.length;
      if (count > 16384) return 0;
      if (glyphs.length)
        plans.push({
          node,
          owner: element,
          paragraph,
          style,
          glyphs,
          nativeWidth: nativeX - firstNativeX,
          originGrid: grid,
        });
    }
    // Keep a shaping run atomic. Nested fallback faces and unsupported tokens
    // must retain all their original DOM paint, without partial transparency.
    if (plans.length - firstPlan !== visibleNodes) plans.length = firstPlan;
  }
  const groups = new Map<HTMLElement, Plan[]>();
  for (const plan of plans) {
    const group = groups.get(plan.paragraph) ?? [];
    group.push(plan);
    groups.set(plan.paragraph, group);
  }
  const plannedOwners = new Set(plans.map((plan) => plan.owner));
  const anchoredFrames = new Map<
    HTMLElement,
    { origin: number; offsets: Map<HTMLElement, number> } | undefined
  >();
  const resolveFrame = (
    parent: HTMLElement,
    cell: Extract<NativeGlyphRun['grid'], { mode: 'paragraph' }>,
  ) => {
    if (anchoredFrames.has(parent)) return anchoredFrames.get(parent);
    const result = (() => {
      if (!cell.anchor) return;
      const frame = parent.getBoundingClientRect(),
        css = getComputedStyle(parent),
        authored = cell.anchor.frame;
      const topPad = (parseFloat(css.paddingTop) || 0) + (parseFloat(css.borderTopWidth) || 0);
      const bottomPad =
        (parseFloat(css.paddingBottom) || 0) + (parseFloat(css.borderBottomWidth) || 0);
      if (
        Math.abs((frame.top - bounds.top) / scale + topPad - authored.top) > 1 / 16 ||
        Math.abs(frame.height / scale - topPad - bottomPad - authored.height) > 1 / 16
      )
        return;
      const anchor =
        css.justifyContent === 'center'
          ? 'ctr'
          : ['end', 'flex-end', 'flow-end'].includes(css.justifyContent)
            ? 'b'
            : ['normal', 'start', 'flex-start', 'flow-start'].includes(css.justifyContent)
              ? 't'
              : undefined;
      if (!anchor) return;
      const paragraphs: HTMLElement[] = [],
        cells: NativeAnchoredCell[] = [];
      for (const child of parent.children) {
        if (!(child instanceof HTMLElement)) return;
        const grid = paragraphCells.get(child);
        if (grid?.mode !== 'paragraph' || !grid.anchor) return;
        const registered = runs.filter(
          (run) => run.grid.paragraph === child && run.element.textContent?.trim(),
        );
        if (!registered.length || registered.some((run) => !plannedOwners.has(run.element))) return;
        const rect = child.getBoundingClientRect(),
          css = getComputedStyle(child);
        const lines = Math.round(rect.height / (scale * grid.height));
        if (lines < 1 || Math.abs(rect.height / scale - lines * grid.height) > lines / 64 + 0.02)
          return;
        paragraphs.push(child);
        cells.push({
          height: grid.height,
          offset: grid.offset,
          lines,
          before: parseFloat(css.marginTop),
          after: parseFloat(css.marginBottom),
          ...(grid.anchor.trimEdge ? { trimDescent: grid.anchor.descent } : {}),
        });
      }
      const layout = resolveAnchoredTextLayout({ ...authored, anchor }, cells);
      return (
        layout && {
          origin: bounds.top + layout.origin * scale,
          offsets: new Map(paragraphs.map((paragraph, i) => [paragraph, layout.offsets[i]])),
        }
      );
    })();
    anchoredFrames.set(parent, result);
    return result;
  };
  let painted = 0;
  for (const [paragraph, group] of groups) {
    if (signal?.aborted) break;
    const rect = paragraph.getBoundingClientRect(),
      css = getComputedStyle(paragraph);
    const cell = paragraphCells.get(paragraph);
    if (!cell) continue;
    if (cell.mode === 'paragraph') {
      const parent = paragraph.parentElement;
      const firstParagraph = parent?.firstElementChild;
      if (!parent || !firstParagraph || !(cell.height > 0) || !Number.isFinite(cell.offset))
        continue;
      const anchored = cell.anchor ? resolveFrame(parent, cell) : undefined;
      if (cell.anchor && !anchored) continue;
      const origin = anchored?.origin ?? firstParagraph.getBoundingClientRect().top;
      const paragraphOffset = anchored?.offsets.get(paragraph) ?? (rect.top - origin) / scale;
      const firstRun = cell.first;
      if (!firstRun) continue;
      const firstWalker = document.createTreeWalker(firstRun, NodeFilter.SHOW_TEXT);
      let firstNode: Text | undefined;
      while (firstWalker.nextNode()) {
        const n = firstWalker.currentNode as Text;
        if (n.data.trim()) {
          firstNode = n;
          break;
        }
      }
      if (!firstNode) continue;
      const firstRange = document.createRange();
      firstRange.setStart(firstNode, 0);
      firstRange.setEnd(firstNode, 1);
      const firstTop = firstRange.getBoundingClientRect().top;
      let valid = true;
      for (const plan of group)
        for (const glyph of plan.glyphs) {
          const lineIndex = Math.round((glyph.rawTop - firstTop) / (cell.height * scale));
          if (
            lineIndex < 0 ||
            Math.abs(glyph.rawTop - firstTop - lineIndex * cell.height * scale) > 0.15 * scale
          ) {
            valid = false;
            break;
          }
          const local = Math.round(paragraphOffset + cell.offset + lineIndex * cell.height);
          glyph.baseline = Math.round((origin + local * scale) * dpr) / dpr;
        }
      if (!valid) continue;
      if (anchored && cell.anchor?.horizontalFrame) {
        const frame = cell.anchor.horizontalFrame;
        const plain = ![
          css.paddingLeft,
          css.paddingRight,
          css.marginLeft,
          css.marginRight,
          css.textIndent,
        ].some((value) => parseFloat(value));
        const same =
          Math.abs((rect.left - bounds.left) / scale - frame.left) < 1 / 16 &&
          Math.abs(rect.width / scale - frame.width) < 1 / 16;
        const factor = ['center', '-webkit-center'].includes(css.textAlign)
          ? 0.5
          : ['right', 'end', '-webkit-right'].includes(css.textAlign)
            ? 1
            : ['left', 'start', '-webkit-left'].includes(css.textAlign)
              ? 0
              : undefined;
        if (plain && same && factor !== undefined) {
          const lines = new Map<number, { plan: Plan; glyph: Glyph }[]>();
          for (const plan of group)
            for (const glyph of plan.glyphs) {
              const line = lines.get(glyph.baseline) ?? [];
              line.push({ plan, glyph });
              lines.set(glyph.baseline, line);
            }
          for (const line of lines.values()) {
            if (new Set(line.map((item) => item.plan)).size !== 1) continue;
            const first = line[0].glyph,
              last = [...line].reverse().find((item) => !/^\s$/u.test(item.glyph.text))?.glyph;
            if (!last) continue;
            // Wrapped trailing spaces retain their DOM advance but do not
            // contribute to the line's visual centering in PowerPoint.
            const width = last.nextLocalX - first.localX,
              grid = line[0].plan.originGrid;
            const correction = frame.left + (frame.width - width) * factor - first.localX;
            for (const { glyph } of line)
              glyph.x =
                bounds.left +
                (Math.floor((glyph.localX + correction) * grid + 1e-7) / grid) * scale;
          }
        }
      }
    } else if (group.length === 1 && cell.horizontalFrame) {
      const frame = cell.horizontalFrame;
      const plain = ![
        css.paddingLeft,
        css.paddingRight,
        css.marginLeft,
        css.marginRight,
        css.textIndent,
      ].some((value) => parseFloat(value));
      // Four CSS layout boundaries can each lose 1/64px. Host translations or
      // resized frames keep the connected DOM origin instead of authored geometry.
      const unchangedFrame =
        Math.abs((rect.left - bounds.left) / scale - frame.left) < 1 / 16 &&
        Math.abs(rect.width / scale - frame.width) < 1 / 16;
      const alignment = css.textAlign;
      const factor = ['center', '-webkit-center'].includes(alignment)
        ? 0.5
        : ['right', 'end', '-webkit-right'].includes(alignment)
          ? 1
          : ['left', 'start', '-webkit-left'].includes(alignment)
            ? 0
            : undefined;
      if (plain && unchangedFrame && factor !== undefined) {
        const plan = group[0];
        const correction =
          frame.left + (frame.width - plan.nativeWidth) * factor - plan.glyphs[0].localX;
        for (const glyph of plan.glyphs) {
          glyph.x =
            bounds.left +
            (Math.floor((glyph.localX + correction) * plan.originGrid + 1e-7) / plan.originGrid) *
              scale;
        }
      }
    }
    const padding = Math.max(...group.map((g) => parseFloat(g.style.fontSize))) * scale * 1.5;
    const glyphs = group.flatMap((g) => g.glyphs);
    const left = Math.floor((Math.min(...glyphs.map((g) => g.x)) - padding) * dpr) / dpr;
    const top = Math.floor((Math.min(...glyphs.map((g) => g.baseline)) - padding) * dpr) / dpr;
    const width = Math.ceil((Math.max(...glyphs.map((g) => g.x)) + padding - left) * dpr);
    const height = Math.ceil((Math.max(...glyphs.map((g) => g.baseline)) + padding - top) * dpr);
    if (width <= 0 || height <= 0 || width > 8192 || height > 8192 || width * height > 16777216)
      continue;
    const textFrame = paragraph.parentElement,
      owner = textFrame?.parentElement;
    if (!textFrame || !owner) continue;
    const frameRect = textFrame.getBoundingClientRect(),
      ownerRect = owner.getBoundingClientRect(),
      frameCss = getComputedStyle(textFrame);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText =
      'position:absolute;pointer-events:none;text-indent:0;padding:0;margin:0;border:0';
    canvas.style.left = `${(left - frameRect.left) / scale}px`;
    canvas.style.top = `${(top - frameRect.top) / scale}px`;
    // Layout coordinates have 1/64px precision. Keep bitmap dimensions integral
    // and compensate through the transform to avoid a second resampling pass.
    const bitmapScale = 1 / (scale * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.transformOrigin = '0 0';
    canvas.style.transform = `scale(${bitmapScale})`;
    const context = canvas.getContext('2d');
    if (!context) continue;
    context.scale(scale * dpr, scale * dpr);
    context.textAlign = 'left';
    context.textBaseline = 'alphabetic';
    context.fontKerning = 'none';
    const supported: Plan[] = [];
    for (const plan of group) {
      const { style, glyphs } = plan;
      context.font = `${style.fontStyle} ${style.fontWeight} ${Math.round(parseFloat(style.fontSize))}px ${style.fontFamily}`;
      // Paint outside the measured text flow, retaining the frame's overflow policy.
      supported.push(plan);
      context.fillStyle = style.webkitTextFillColor || style.color;
      for (const g of glyphs)
        context.fillText(g.text, (g.x - left) / scale, (g.baseline - top) / scale);
    }
    if (!supported.length) continue;
    if (signal?.aborted) continue;
    for (const { node } of supported) {
      node.parentElement!.style.webkitTextFillColor = 'transparent';
    }
    if (css.position === 'static') paragraph.style.position = 'relative';
    const layer = document.createElement('div');
    layer.setAttribute('aria-hidden', 'true');
    layer.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;overflow:clip;pointer-events:none';
    layer.append(canvas);
    layer.style.left = `${(frameRect.left - ownerRect.left) / scale}px`;
    layer.style.top = `${(frameRect.top - ownerRect.top) / scale}px`;
    layer.style.width = `${frameRect.width / scale}px`;
    layer.style.height = `${frameRect.height / scale}px`;
    layer.style.overflowX = frameCss.overflowX === 'visible' ? 'visible' : 'clip';
    layer.style.overflowY = frameCss.overflowY === 'visible' ? 'visible' : 'clip';
    owner.append(layer);
    const paintedBounds = canvas.getBoundingClientRect();
    canvas.style.transform = `matrix(${bitmapScale},0,0,${bitmapScale},${(left - paintedBounds.left) / scale},${(top - paintedBounds.top) / scale})`;
    painted++;
  }
  return painted;
}

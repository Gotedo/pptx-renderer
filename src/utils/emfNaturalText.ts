import { readEmfNaturalText, type EmfFontMetrics } from './emfNativeText';

interface SvgNode {
  tag: string;
  attrs: Record<string, string | number>;
  text?: string;
  children?: SvgNode[];
}
const key = (value: string) =>
  value
    .trim()
    .replace(/^['"]|['"]$/gu, '')
    .toLowerCase();
const numbers = (value: string | number | undefined) =>
  String(value ?? '')
    .trim()
    .split(/[ ,]+/u)
    .map(Number);

/** Let the supplied font shape verified horizontal Mac calls at fractional positions. */
export function normalizePowerPointMacSvgText(
  tree: SvgNode,
  input: Uint8Array,
  faces: readonly EmfFontMetrics[],
): void {
  const calls = readEmfNaturalText(input);
  if (!calls?.length) return;
  const nodes: SvgNode[] = [];
  const collect = (node: SvgNode) => {
    if (node.tag === 'text' && node.text?.trim()) nodes.push(node);
    for (const child of node.children ?? []) collect(child);
  };
  collect(tree);
  // Refuse partial or guessed associations, including decoder-split glyph runs.
  if (nodes.length !== calls.length || calls.some((call, i) => call.text !== nodes[i].text)) return;
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const viewport = numbers(tree.attrs.viewBox),
    width = view.getInt32(16, true) - view.getInt32(8, true) + 1;
  const scale = viewport.length === 4 && width > 0 ? viewport[2] / width : NaN;
  calls.forEach((call, i) => {
    // Mac ExtTextOutW paints literal fraction-slash digits at their authored
    // size. HarfBuzz implicitly enables numr/dnom around U+2044 even with frac
    // disabled; suppress all three without changing text, positions or kerning.
    const node = nodes[i],
      attrs = node.attrs;
    if (/[0-9]+\u2044[0-9]+/u.test(call.text)) {
      const style = String(attrs.style ?? '');
      if (
        attrs['font-feature-settings'] === undefined &&
        !/(?:^|;)\s*font-feature-settings\s*:/iu.test(style)
      ) {
        attrs.style = `${style ? style + ';' : ''}font-feature-settings:'frac' 0,'numr' 0,'dnom' 0`;
      }
    }
    if (!call.eligible || !call.font) return;
    const font = call.font;
    const families = (face: EmfFontMetrics) => [face.family, ...face.metadata.families].map(key);
    const face = faces.find(
      (face) =>
        families(face).includes(key(font.family)) &&
        face.metadata.weight === (font.weight || 400) &&
        face.metadata.italic === font.italic,
    );
    if (!face || !families(face).includes(key(String(attrs['font-family'] ?? '')))) return;
    const xs = numbers(attrs.x),
      ys = numbers(attrs.y),
      transform = attrs.transform;
    if (
      xs.length < 2 ||
      xs.length !== Array.from(call.text).length ||
      !xs.every(Number.isFinite) ||
      attrs.y === undefined ||
      ys.length !== 1 ||
      !ys.every(Number.isFinite) ||
      attrs.textLength !== undefined ||
      attrs['text-anchor'] !== undefined ||
      attrs.dx !== undefined ||
      attrs.dy !== undefined
    )
      return;
    if (transform !== undefined) {
      const matrix = String(transform).match(/^matrix\(([^)]+)\)$/u);
      const values = matrix ? numbers(matrix[1]) : [];
      if (
        values.length !== 6 ||
        !values.every(Number.isFinite) ||
        values[0] <= 0 ||
        values[3] <= 0 ||
        values[1] !== 0 ||
        values[2] !== 0
      )
        return;
    }
    const alignment = call.align & 6;
    if (alignment) {
      if (!call.identityMap || transform !== undefined || !Number.isFinite(scale) || scale <= 0)
        return;
      attrs.x = String((call.referenceX - view.getInt32(8, true)) * scale);
      attrs['text-anchor'] = alignment === 6 ? 'middle' : 'end';
    } else attrs.x = String(xs[0]);
  });
}

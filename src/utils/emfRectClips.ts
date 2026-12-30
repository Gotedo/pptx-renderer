export interface EmfRasterSize {
  width: number;
  height: number;
}
interface SvgTree {
  tag: string;
  attrs: Record<string, string | number>;
  children?: SvgTree[];
}
const PATH_TOKENS = /[MmLlZz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/gu;

/** Recognize only the decoder's closed, single rectangular contour. */
function rectangle(d: string): number[] | undefined {
  if (d.length > 1024) return;
  const t = d.match(PATH_TOKENS) ?? [];
  if (
    t.join('') !== d.replace(/[\s,]+/gu, '') ||
    (t.length !== 11 && t.length !== 14) ||
    t[0] !== 'M' ||
    t[3] !== 'l' ||
    t[10] !== 'z' ||
    (t.length === 14 && (t[11] !== 'm' || Number(t[12]) !== 0 || Number(t[13]) !== 0))
  )
    return;
  const [x, y, w, a, b, h, c, e] = [t[1], t[2], t[4], t[5], t[6], t[7], t[8], t[9]].map(Number);
  if (
    [x, y, w, a, b, h, c, e].every(Number.isFinite) &&
    w > 0 &&
    h > 0 &&
    a === 0 &&
    b === 0 &&
    e === 0 &&
    c === -w
  )
    return [x, y, w, h];
}

/** Native Mac rectangular regions cover every intersected picture-layout pixel. */
export function roundEmfRectangularClips(tree: SvgTree, size: EmfRasterSize): void {
  const box = String(tree.attrs.viewBox ?? '')
    .trim()
    .split(/[ ,]+/u)
    .map(Number);
  if (
    box.length !== 4 ||
    !box.every(Number.isFinite) ||
    box[2] <= 0 ||
    box[3] <= 0 ||
    ![size.width, size.height].every((v) => Number.isFinite(v) && v > 0 && v <= 1e7)
  )
    return;
  const pending = [tree];
  let visited = 0;
  while (pending.length && visited++ < 200000) {
    const node = pending.pop()!;
    if (node.attrs.transform !== undefined) continue;
    if (node.tag === 'clipPath') {
      if (node.attrs.clipPathUnits !== undefined && node.attrs.clipPathUnits !== 'userSpaceOnUse')
        continue;
      if (node.children?.length !== 1) continue;
      const path = node.children[0];
      if (
        path.tag !== 'path' ||
        path.attrs.transform !== undefined ||
        typeof path.attrs.d !== 'string'
      )
        continue;
      const rect = rectangle(path.attrs.d);
      if (!rect) continue;
      const [x, y, w, h] = rect;
      // Remove only floating-point noise at an already integral pixel boundary.
      const left =
        box[0] + (Math.floor(((x - box[0]) * size.width) / box[2] + 1e-7) * box[2]) / size.width;
      const top =
        box[1] + (Math.floor(((y - box[1]) * size.height) / box[3] + 1e-7) * box[3]) / size.height;
      const right =
        box[0] + (Math.ceil(((x + w - box[0]) * size.width) / box[2] - 1e-7) * box[2]) / size.width;
      const bottom =
        box[1] +
        (Math.ceil(((y + h - box[1]) * size.height) / box[3] - 1e-7) * box[3]) / size.height;
      if ([left, top, right, bottom].every(Number.isFinite))
        path.attrs.d = `M${left} ${top}h${right - left}v${bottom - top}h${left - right}z`;
    } else if (node.children) for (const child of node.children) pending.push(child);
  }
}

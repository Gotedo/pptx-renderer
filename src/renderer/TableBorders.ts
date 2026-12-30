/** Table borders paint on grid centerlines and do not contribute to cell layout. */
export interface TableBorderPaint {
  width: number;
  color: string;
  style: string;
  dashKind?: string;
  cap?: string;
}
export interface TableCellBorders {
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
  sides: Partial<Record<'Top' | 'Bottom' | 'Left' | 'Right', TableBorderPaint>>;
}
export interface TableBorderSegment extends TableBorderPaint {
  axis: 'h' | 'v';
  boundary: number;
  start: number;
  end: number;
}

const SIDES = ['Top', 'Bottom', 'Left', 'Right'] as const;
const dashKinds = new WeakMap<HTMLElement, Map<string, { dashKind: string; cap: string }>>();
// Native flat-cap presets, expressed in stroke-width multiples.
const NATIVE_DASH_PATTERNS: Record<string, readonly number[]> = {
  dot: [1, 3],
  dash: [4, 3],
  lgDash: [8, 3],
  dashDot: [4, 3, 1, 3],
  lgDashDot: [8, 3, 1, 3],
  lgDashDotDot: [8, 3, 1, 3, 1, 3],
  sysDot: [1, 1],
  sysDash: [3, 1],
  sysDashDot: [3, 1, 1, 1],
  sysDashDotDot: [3, 1, 1, 1, 1, 1],
};

export function rememberTableBorderDash(
  element: HTMLElement,
  side: string,
  kind: string,
  cap = 'flat',
): void {
  let kinds = dashKinds.get(element);
  if (!kinds) {
    kinds = new Map();
    dashKinds.set(element, kinds);
  }
  kinds.set(side, { dashKind: kind, cap });
}
const STYLE_PRIORITY: Record<string, number> = {
  hidden: 9,
  double: 8,
  solid: 7,
  dashed: 6,
  dotted: 5,
  ridge: 4,
  outset: 3,
  groove: 2,
  inset: 1,
};

/** Keep resolved color/style metadata, but remove the CSS border's layout contribution. */
export function captureTableCellBorders(
  element: HTMLTableCellElement,
  row: number,
  column: number,
  rowSpan: number,
  columnSpan: number,
): TableCellBorders {
  const sides: TableCellBorders['sides'] = {};
  for (const side of SIDES) {
    const width = parseFloat(element.style[`border${side}Width`]);
    const style = element.style[`border${side}Style`];
    if (!Number.isFinite(width) || width <= 0 || !style || style === 'none') continue;
    sides[side] = {
      width,
      style,
      color: element.style[`border${side}Color`] || '#000000',
      ...dashKinds.get(element)?.get(`border${side}`),
    };
    element.style[`border${side}Width`] = '0px';
  }
  return { row, column, rowSpan, columnSpan, sides };
}

/** Split merged/conditional edges at grid boundaries, select a winner, then coalesce. */
export function resolveTableBorderSegments(
  cells: readonly TableCellBorders[],
  rowCount: number,
  columnCount: number,
): TableBorderSegment[] {
  const groups = new Map<string, TableBorderSegment[]>();
  for (const cell of cells) {
    const bottom = Math.min(rowCount, cell.row + cell.rowSpan);
    const right = Math.min(columnCount, cell.column + cell.columnSpan);
    for (const side of SIDES) {
      const paint = cell.sides[side];
      if (!paint) continue;
      const horizontal = side === 'Top' || side === 'Bottom';
      const edge: TableBorderSegment = {
        ...paint,
        axis: horizontal ? 'h' : 'v',
        boundary:
          side === 'Top'
            ? cell.row
            : side === 'Bottom'
              ? bottom
              : side === 'Left'
                ? cell.column
                : right,
        start: horizontal ? cell.column : cell.row,
        end: horizontal ? right : bottom,
      };
      if (edge.start < 0 || edge.start >= edge.end || edge.boundary < 0) continue;
      const key = `${edge.axis}:${edge.boundary}`;
      const group = groups.get(key) ?? [];
      group.push(edge);
      groups.set(key, group);
    }
  }
  const result: TableBorderSegment[] = [];
  for (const group of groups.values()) {
    const points = [...new Set(group.flatMap((edge) => [edge.start, edge.end]))].sort(
      (a, b) => a - b,
    );
    let previous: TableBorderSegment | undefined;
    for (let i = 1; i < points.length; i++) {
      const start = points[i - 1],
        end = points[i];
      const candidates = group.filter((edge) => edge.start <= start && edge.end >= end);
      candidates.sort(
        (a, b) =>
          Number(b.style === 'hidden') - Number(a.style === 'hidden') ||
          b.width - a.width ||
          (STYLE_PRIORITY[b.style] ?? 0) - (STYLE_PRIORITY[a.style] ?? 0),
      );
      const winner = candidates[0];
      if (!winner) {
        previous = undefined;
        continue;
      }
      if (
        previous &&
        previous.end === start &&
        previous.width === winner.width &&
        previous.style === winner.style &&
        previous.color === winner.color &&
        previous.dashKind === winner.dashKind &&
        previous.cap === winner.cap
      ) {
        previous.end = end;
      } else {
        previous = { ...winner, start, end };
        result.push(previous);
      }
    }
  }
  return result;
}

function cumulative(values: readonly number[]): number[] {
  const out = [0];
  for (const value of values)
    out.push(out[out.length - 1] + Math.max(0, Number.isFinite(value) ? value : 0));
  return out;
}

export function paintTableBorders(
  svg: SVGSVGElement,
  cells: readonly TableCellBorders[],
  rowHeights: readonly number[],
  columnWidths: readonly number[],
): void {
  const xs = cumulative(columnWidths),
    ys = cumulative(rowHeights);
  svg.setAttribute('width', String(xs[xs.length - 1]));
  svg.setAttribute('height', String(ys[ys.length - 1]));
  const paths = document.createDocumentFragment();
  for (const edge of resolveTableBorderSegments(cells, rowHeights.length, columnWidths.length)) {
    if (edge.style === 'hidden') continue;
    const along = edge.axis === 'h' ? xs : ys;
    const across = edge.axis === 'h' ? ys : xs;
    const nativeDashes = edge.dashKind ? NATIVE_DASH_PATTERNS[edge.dashKind] : undefined;
    const extension = nativeDashes ? edge.width / 2 : 0;
    const [a, b, c] = [
      along[edge.start] - extension,
      along[edge.end] + extension,
      across[edge.boundary],
    ];
    if (![a, b, c].every(Number.isFinite)) continue;
    const strokes = edge.style === 'double' ? [-edge.width / 3, edge.width / 3] : [0];
    for (const offset of strokes) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute(
        'd',
        edge.axis === 'h' ? `M${a},${c + offset} H${b}` : `M${c + offset},${a} V${b}`,
      );
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', edge.color);
      path.setAttribute(
        'stroke-width',
        String(edge.style === 'double' ? edge.width / 3 : edge.width),
      );
      path.setAttribute(
        'stroke-linecap',
        nativeDashes
          ? edge.cap === 'rnd'
            ? 'round'
            : 'butt'
          : edge.style === 'dotted'
            ? 'round'
            : 'square',
      );
      if (nativeDashes)
        path.setAttribute(
          'stroke-dasharray',
          nativeDashes
            .map(
              (n, i) =>
                // PowerPoint shortens painted runs and extends gaps to compensate round caps.
                (edge.cap === 'rnd' ? (i % 2 ? n + 1 : Math.max(0.001, n - 1)) : n) * edge.width,
            )
            .join(' '),
        );
      else if (edge.style === 'dashed')
        path.setAttribute('stroke-dasharray', `${edge.width * 3} ${edge.width * 3}`);
      else if (edge.style === 'dotted')
        path.setAttribute('stroke-dasharray', `0 ${edge.width * 2}`);
      paths.appendChild(path);
    }
  }
  svg.replaceChildren(paths);
}

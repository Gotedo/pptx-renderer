import { describe, expect, it } from 'vitest';
import {
  captureTableCellBorders,
  paintTableBorders,
  rememberTableBorderDash,
  resolveTableBorderSegments,
  type TableCellBorders,
} from '../../../src/renderer/TableBorders';

const paint = (color: string, width = 1, style = 'solid') => ({ color, width, style });
const cell = (
  row: number,
  column: number,
  sides: TableCellBorders['sides'],
  rowSpan = 1,
  columnSpan = 1,
): TableCellBorders => ({ row, column, sides, rowSpan, columnSpan });

describe('table border grid', () => {
  it('compensates round caps in native dot presets without enlarging the dots', () => {
    const td = document.createElement('td');
    td.style.borderTop = '2px dotted red';
    rememberTableBorderDash(td, 'borderTop', 'dot', 'rnd');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    paintTableBorders(svg, [captureTableCellBorders(td, 0, 0, 1, 1)], [32], [100]);
    expect(svg.querySelector('path')?.getAttribute('stroke-linecap')).toBe('round');
    expect(svg.querySelector('path')?.getAttribute('stroke-dasharray')).toBe('0.002 8');
  });
  it.each([
    ['dot', [1, 3]],
    ['dash', [4, 3]],
    ['lgDash', [8, 3]],
    ['dashDot', [4, 3, 1, 3]],
    ['lgDashDot', [8, 3, 1, 3]],
    ['lgDashDotDot', [8, 3, 1, 3, 1, 3]],
    ['sysDot', [1, 1]],
    ['sysDash', [3, 1]],
    ['sysDashDot', [3, 1, 1, 1]],
    ['sysDashDotDot', [3, 1, 1, 1, 1, 1]],
  ] as const)(
    'preserves the native %s preset and half-width endpoint extension',
    (kind, pattern) => {
      const td = document.createElement('td');
      td.style.borderTop = '2px dashed red';
      rememberTableBorderDash(td, 'borderTop', kind);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      paintTableBorders(svg, [captureTableCellBorders(td, 0, 0, 1, 1)], [32], [100]);
      const p = svg.querySelector('path')!;
      expect(p.getAttribute('stroke-dasharray')).toBe(pattern.map((n) => n * 2).join(' '));
      expect(p.getAttribute('stroke-linecap')).toBe('butt');
      expect(p.getAttribute('d')).toBe('M-1,0 H101');
    },
  );
  it('keeps adjacent source presets distinct even when their CSS styles match', () => {
    const edges = resolveTableBorderSegments(
      [
        cell(0, 0, { Top: { ...paint('red', 2, 'dashed'), dashKind: 'dash' } }),
        cell(0, 1, { Top: { ...paint('red', 2, 'dashed'), dashKind: 'lgDash' } }),
      ],
      1,
      2,
    );
    expect(edges).toHaveLength(2);
  });
  it('resolves a merged edge separately for each neighboring cell', () => {
    const edges = resolveTableBorderSegments(
      [
        cell(0, 0, { Bottom: paint('red') }, 1, 2),
        cell(1, 0, { Top: paint('blue', 3) }),
        cell(1, 1, { Top: paint('green') }),
      ],
      2,
      2,
    );
    expect(edges.map((e) => [e.start, e.end, e.color, e.width])).toEqual([
      [0, 1, 'blue', 3],
      [1, 2, 'red', 1],
    ]);
  });
  it('prefers the stronger style on equal-width edges and coalesces matching segments', () => {
    const edges = resolveTableBorderSegments(
      [
        cell(0, 0, { Bottom: paint('red', 2, 'dotted') }, 1, 2),
        cell(1, 0, { Top: paint('blue', 2) }),
        cell(1, 1, { Top: paint('blue', 2) }),
      ],
      2,
      2,
    );
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ start: 0, end: 2, color: 'blue', style: 'solid' });
  });
  it('preserves alpha colors and hidden suppression independently of width', () => {
    const edges = resolveTableBorderSegments(
      [
        cell(0, 0, { Bottom: paint('rgba(0,0,255,0.5)', 5) }),
        cell(1, 0, { Top: paint('red', 1, 'hidden') }),
      ],
      2,
      1,
    );
    expect(edges[0].style).toBe('hidden');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    paintTableBorders(svg, [cell(0, 0, { Top: paint('rgba(0,0,255,0.5)', 4 / 3) })], [32], [100]);
    expect(svg.querySelector('path')?.getAttribute('stroke')).toBe('rgba(0,0,255,0.5)');
  });
  it('keeps no-fill sides absent while removing painted border layout widths', () => {
    const td = document.createElement('td');
    td.style.borderTop = '1.33333px solid red';
    const captured = captureTableCellBorders(td, 0, 0, 1, 1);
    expect(td.style.borderTopWidth).toBe('0px');
    expect(td.style.borderBottom).toBe('');
    expect(captured.sides.Top?.width).toBeCloseTo(4 / 3);
    expect(captured.sides.Bottom).toBeUndefined();
  });
  it('renders double rails and dotted/dashed strokes without duplicate shared edges', () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    paintTableBorders(
      svg,
      [
        cell(0, 0, {
          Top: paint('red', 6, 'double'),
          Bottom: paint('blue', 2, 'dotted'),
          Left: paint('green', 2, 'dashed'),
        }),
      ],
      [32],
      [100],
    );
    const paths = [...svg.querySelectorAll('path')];
    expect(paths).toHaveLength(4);
    expect(
      paths
        .filter((p) => p.getAttribute('stroke') === 'red')
        .map((p) => p.getAttribute('stroke-width')),
    ).toEqual(['2', '2']);
    expect(
      paths.find((p) => p.getAttribute('stroke') === 'blue')?.getAttribute('stroke-linecap'),
    ).toBe('round');
    expect(
      paths.find((p) => p.getAttribute('stroke') === 'green')?.getAttribute('stroke-dasharray'),
    ).toBe('6 6');
  });
});

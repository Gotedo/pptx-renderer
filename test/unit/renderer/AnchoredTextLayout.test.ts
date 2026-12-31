import { describe, expect, it } from 'vitest';
import { resolveAnchoredTextLayout } from '../../../src/renderer/AnchoredTextLayout';

const line = {
  height: 86.4,
  offset: 64.8,
  lines: 7,
  before: 0,
  after: -9.6,
  trimDescent: (57.6 * 512) / 2484,
};
const sourceFrame = {
  top: 664652 / 9525 + 4.8,
  height: 5873107 / 9525 - 9.6,
  anchor: 'b' as const,
};

describe('native anchored paragraph grids', () => {
  it('matches all seven independently observed baselines of the fractional bottom frame', () => {
    const grid = resolveAnchoredTextLayout(sourceFrame, [line])!;
    expect(grid.blockHeight).toBeCloseTo(595.072463768116, 8);
    expect(grid.origin).toBeCloseTo(86.5064338696793, 8);
    expect(
      Array.from({ length: 7 }, (_, i) =>
        Math.round(grid.origin + Math.round(grid.offsets[0] + line.offset + i * line.height)),
      ),
    ).toEqual([152, 238, 325, 411, 497, 584, 670]);
  });

  it.each([
    ['t', 140],
    ['ctr', 146],
    ['b', 152],
  ] as const)('matches the native terminal-style matrix at anchor %s', (anchor, baseline) => {
    const grid = resolveAnchoredTextLayout({ ...sourceFrame, anchor }, [line])!;
    expect(Math.round(grid.origin + Math.round(line.offset))).toBe(baseline);
  });

  it('uses the default line unit descent for separate Arial paragraphs', () => {
    const cells = Array.from({ length: 3 }, (_, i) => ({
      height: 63.36,
      offset: 47.52,
      lines: 1,
      before: 0,
      after: 0,
      ...(i === 2 ? { trimDescent: (57.6 * 434) / 2288 } : {}),
    }));
    const grid = resolveAnchoredTextLayout(
      { top: 25.17 + 45719 / 9525, height: 320 - (2 * 45719) / 9525, anchor: 'b' },
      cells,
    )!;
    expect(grid.offsets).toEqual([0, 63.36, 126.72]);
    expect(Math.round(grid.origin + Math.round(cells[0].offset))).toBe(203);
  });

  it('retains authored paragraph spacing and exclusive last-edge trimming', () => {
    const grid = resolveAnchoredTextLayout({ top: 10, height: 200, anchor: 'ctr' }, [
      { height: 40, offset: 30, lines: 2, before: 5, after: 7 },
      { height: 60, offset: 45, lines: 1, before: 3, after: -2 },
    ])!;
    expect(grid).toEqual({ origin: 33.5, blockHeight: 153, offsets: [5, 95] });
  });

  it('allows a block taller than its fixed frame and preserves zero descent', () => {
    const grid = resolveAnchoredTextLayout({ top: 10, height: 20, anchor: 'b' }, [
      { height: 40, offset: 30, lines: 2, before: 0, after: 17, trimDescent: 0 },
    ])!;
    expect(grid).toEqual({ origin: -40, blockHeight: 70, offsets: [0] });
  });

  it.each([
    { top: NaN, height: 100, anchor: 'b' },
    { top: 0, height: -1, anchor: 'b' },
    { top: 0, height: Infinity, anchor: 'b' },
    { top: 0, height: 100, anchor: 'dist' },
  ])('rejects invalid frame geometry %j', (frame) => {
    expect(resolveAnchoredTextLayout(frame as typeof sourceFrame, [line])).toBeUndefined();
  });

  it.each([
    { height: 0 },
    { offset: NaN },
    { lines: 0 },
    { lines: 1.5 },
    { before: Infinity },
    { after: NaN },
    { trimDescent: -1 },
  ])('rejects invalid paragraph cells %j', (overrides) => {
    expect(resolveAnchoredTextLayout(sourceFrame, [{ ...line, ...overrides }])).toBeUndefined();
  });
});

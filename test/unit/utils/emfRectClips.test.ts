import { describe, expect, it } from 'vitest';
import { roundEmfRectangularClips } from '../../../src/utils/emfRectClips';

function fixture(d = 'M1 1l8 0 0 8-8 0zm0 0') {
  return {
    tag: 'svg',
    attrs: { viewBox: '0 0 100 100' },
    children: [
      { tag: 'clipPath', attrs: {}, children: [{ tag: 'path', attrs: { d } }] },
      { tag: 'path', attrs: { d } },
    ],
  };
}
describe('native Mac rectangular clip raster coverage', () => {
  it('rounds a rectangular region outward at the picture raster size', () => {
    const tree = fixture();
    roundEmfRectangularClips(tree, { width: 50, height: 25 });
    expect(tree.children[0].children![0].attrs.d).toBe('M0 0h10v12h-10z');
    expect(tree.children[1].attrs.d).toBe('M1 1l8 0 0 8-8 0zm0 0');
  });
  it('keeps exact pixel boundaries and supports negative origins', () => {
    const tree = fixture('M-4-4l8 0 0 8-8 0z');
    tree.attrs.viewBox = '-10 -10 100 100';
    roundEmfRectangularClips(tree, { width: 50, height: 50 });
    expect(tree.children[0].children![0].attrs.d).toBe('M-4 -4h8v8h-8z');
  });
  it.each([
    'M0 0l10 0 0 10-8 0z',
    'M0 0L10 10L0 10z',
    'M0 0C1 2 3 4 5 6z',
    'M0 0l8 0 0 8-8 0zm1 1',
    'MNaN 0l8 0 0 8-8 0z',
  ])('retains unrecognized or non-rectangular paths: %s', (d) => {
    const tree = fixture(d);
    roundEmfRectangularClips(tree, { width: 50, height: 50 });
    expect(tree.children[0].children![0].attrs.d).toBe(d);
  });
  it.each([0, -1, Infinity, NaN])('ignores an invalid raster extent %s', (width) => {
    const tree = fixture();
    const before = JSON.stringify(tree);
    roundEmfRectangularClips(tree, { width, height: 50 });
    expect(JSON.stringify(tree)).toBe(before);
  });
  it.each(['transform', 'clipPathUnits'])(
    'preserves unverified clip coordinates with %s',
    (attribute) => {
      const tree = fixture();
      Object.assign(tree.children[0].attrs, {
        [attribute]: attribute === 'transform' ? 'scale(2)' : 'objectBoundingBox',
      });
      const before = JSON.stringify(tree);
      roundEmfRectangularClips(tree, { width: 50, height: 50 });
      expect(JSON.stringify(tree)).toBe(before);
    },
  );
});

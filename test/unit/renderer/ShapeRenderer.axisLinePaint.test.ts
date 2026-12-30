import { describe, expect, it } from 'vitest';
import { parseShapeNode } from '../../../src/model/nodes/ShapeNode';
import { renderShape } from '../../../src/renderer/ShapeRenderer';
import { createMockRenderContext } from '../helpers/mockContext';
import { xmlNode } from '../helpers/xmlNode';

function fixture({
  width = 8,
  vertical = false,
  rotation = 0,
  cap = 'flat',
  dash = '',
  flipH = false,
  flipV = false,
  preset = 'line',
  marker = '',
  paint = '<solidFill><srgbClr val="DC1428"/></solidFill>',
  effect = '',
} = {}) {
  return parseShapeNode(
    xmlNode(
      `<cxnSp><nvCxnSpPr><cNvPr id="1" name="axis line"/><cNvCxnSpPr/><nvPr/></nvCxnSpPr><spPr><xfrm rot="${rotation * 60000}" flipH="${+flipH}" flipV="${+flipV}"><off x="192405" y="292417"/><ext cx="${vertical ? 0 : 1143000}" cy="${vertical ? 762000 : 0}"/></xfrm><prstGeom prst="${preset}"><avLst/></prstGeom><ln w="${Math.round(width * 9525)}" cap="${cap}">${paint}${dash ? `<prstDash val="${dash}"/>` : ''}${marker}</ln>${effect}</spPr></cxnSp>`,
    ),
  );
}
const path = (node = fixture(), ctx = createMockRenderContext()) =>
  renderShape(node, ctx).querySelector('svg > path')!;

describe('zero-extent line paint origin', () => {
  it.each([2, 4, 8])('uses the authored horizontal/vertical axis for a %ipx stroke', (width) => {
    expect(path(fixture({ width })).getAttribute('d')).toBe('M0,0 L120,0');
    expect(path(fixture({ width, vertical: true })).getAttribute('d')).toBe('M0,0 L0,80');
  });
  it.each(['line', 'lineInv', 'straightConnector1'])(
    'normalizes the paint of %s without changing its viewport extent',
    (preset) => {
      const el = renderShape(fixture({ preset }), createMockRenderContext());
      expect(el.style.height).toBe('1px');
      expect(el.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 120 1');
      expect(el.querySelector('svg > path')!.getAttribute('d')).toBe('M0,0 L120,0');
    },
  );
  it.each([2 / 3, 1, 4 / 3, 3, 5])(
    'retains existing thin/odd/fractional paint at %spx',
    (width) => {
      expect(path(fixture({ width })).getAttribute('d')).toBe('M0,0.5 L120,0.5');
    },
  );
  it.each(['flat', 'sq', 'rnd'])('preserves %s caps and dash styling', (cap) => {
    const p = path(fixture({ cap, dash: 'dash' }));
    expect(p.getAttribute('d')).toBe('M0,0 L120,0');
    expect(p.getAttribute('stroke-linecap')).toBe(
      { flat: 'butt', sq: 'square', rnd: 'round' }[cap],
    );
    expect(p.getAttribute('stroke-dasharray')).not.toBeNull();
  });
  it('preserves flipped dash direction instead of rebuilding an unflipped segment', () => {
    expect(path(fixture({ flipH: true, dash: 'dash' })).getAttribute('d')).toBe('M120,0 L0,0');
    expect(path(fixture({ vertical: true, flipV: true, dash: 'dash' })).getAttribute('d')).toBe(
      'M0,80 L0,0',
    );
  });
  it('retains paint opacity', () => {
    const p = path(
      fixture({
        paint: '<solidFill><srgbClr val="DC1428"><alpha val="50000"/></srgbClr></solidFill>',
      }),
    );
    expect(p.getAttribute('d')).toBe('M0,0 L120,0');
    expect(p.getAttribute('stroke')).toContain('0.5');
  });
  it('uses the resolved theme line width', () => {
    const node = parseShapeNode(
      xmlNode(
        '<cxnSp><spPr><xfrm><off x="0" y="0"/><ext cx="1143000" cy="0"/></xfrm><prstGeom prst="line"/></spPr><style><lnRef idx="1"><srgbClr val="DC1428"/></lnRef></style></cxnSp>',
      ),
    );
    const ctx = createMockRenderContext();
    ctx.theme.lineStyles = [
      xmlNode('<ln w="38100"><solidFill><srgbClr val="DC1428"/></solidFill></ln>'),
    ];
    expect(path(node, ctx).getAttribute('d')).toBe('M0,0 L120,0');
  });
  it('allows a flipped axis-aligned ancestor whose coordinates are already remapped', () => {
    const ctx = createMockRenderContext({
      groupTransformHasRotationOrFlip: true,
      parentToSlide: [1, 0, 0, 1, 20, 40],
    });
    expect(path(fixture(), ctx).getAttribute('d')).toBe('M0,0 L120,0');
  });
  it('keeps rotated nodes, rotated ancestors, and projected group scenes in their existing lanes', () => {
    expect(path(fixture({ rotation: 15 })).getAttribute('d')).toBe('M0,0.5 L120,0.5');
    for (const ctx of [
      createMockRenderContext({ parentToSlide: [0, 1, -1, 0, 20, 40] }),
      createMockRenderContext({ groupAncestorHas3dScene: true }),
    ])
      expect(path(fixture(), ctx).getAttribute('d')).toBe('M0,0.5 L120,0.5');
  });
  it('preserves arrow insets, gradient paint, and effects', () => {
    const arrow = path(fixture({ marker: '<headEnd type="triangle"/>' }));
    expect(arrow.getAttribute('marker-start')).not.toBeNull();
    expect(arrow.getAttribute('d')).toContain(',0.5');
    const gradient =
      '<gradFill><gsLst><gs pos="0"><srgbClr val="FF0000"/></gs><gs pos="100000"><srgbClr val="0000FF"/></gs></gsLst><lin ang="0"/></gradFill>';
    expect(path(fixture({ paint: gradient })).getAttribute('d')).toBe('M0,0.5 L120,0.5');
    expect(
      path(
        fixture({
          effect:
            '<effectLst><outerShdw blurRad="10000"><srgbClr val="000000"/></outerShdw></effectLst>',
        }),
      ).getAttribute('d'),
    ).toBe('M0,0.5 L120,0.5');
  });
  it('keeps non-axis and non-basic connector geometry unchanged', () => {
    const node = fixture();
    node.size.h = 0.2;
    expect(path(node).getAttribute('d')).toBe('M0,0 L120,0.2');
    expect(path(fixture({ preset: 'bentConnector2' })).getAttribute('d')).toBe(
      'M0,0 L120,0 L120,0',
    );
  });
});

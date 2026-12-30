import { describe, expect, it } from 'vitest';
import { parseXml } from '../../../src/parser/XmlParser';
import { parseTableNode } from '../../../src/model/nodes/TableNode';
import { renderTable } from '../../../src/renderer/TableRenderer';
import { createMockRenderContext } from '../helpers/mockContext';

function fixture() {
  const cell = (text: string) =>
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="2000"><a:latin typeface="Arial"/></a:rPr><a:t>${text}</a:t></a:r></a:p></a:txBody><a:tcPr marL="0" marR="0" marT="0" marB="0">${['T', 'B', 'L', 'R'].map((side) => `<a:ln${side} w="12700"><a:solidFill><a:srgbClr val="336699"/></a:solidFill></a:ln${side}>`).join('')}</a:tcPr></a:tc>`;
  const frame = parseXml(
    `<p:graphicFrame xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:nvGraphicFramePr><p:cNvPr id="1" name="table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="0"/><a:ext cx="1905000" cy="1104900"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="952500"/><a:gridCol w="952500"/></a:tblGrid><a:tr h="152400">${cell('Ag')}${cell('Ag')}</a:tr><a:tr h="952500">${cell('Ag')}${cell('Ag')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
  );
  return parseTableNode(frame);
}

describe('native table grid layout', () => {
  it('uses independent row minimums and allows the table to grow', () => {
    const el = renderTable(fixture(), createMockRenderContext());
    const table = el.querySelector('table')!;
    expect(table.style.height).toBe('auto');
    expect([...table.rows].map((r) => r.style.height)).toEqual(['16px', '100px']);
    expect(el.style.overflow).toBe('visible');
    expect(el.querySelector('td div')?.getAttribute('style')).toContain('line-height: 1.2');
  });
  it('paints fractional borders without adding to cell padding or row height', () => {
    const el = renderTable(fixture(), createMockRenderContext());
    const cell = el.querySelector('td')!;
    expect(cell.style.borderTopWidth).toBe('0px');
    const svg = el.querySelector('svg[data-pptx-table-borders]')!;
    expect(svg).not.toBeNull();
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    const stroke = svg.querySelector('path')!;
    expect(Number(stroke.getAttribute('stroke-width'))).toBeCloseTo(4 / 3);
    expect(stroke.getAttribute('stroke')).toBe('rgb(51, 102, 153)');
  });
  it('coalesces shared cell edges into one painted grid', () => {
    const el = renderTable(fixture(), createMockRenderContext());
    const paths = [...el.querySelectorAll('svg[data-pptx-table-borders] path')];
    expect(paths).toHaveLength(6);
    expect(new Set(paths.map((p) => p.getAttribute('d'))).size).toBe(6);
  });
  it('keeps columns and authored rows scaled after parent group remapping', () => {
    const node = fixture();
    node.size = { w: 400, h: 232 };
    const el = renderTable(node, createMockRenderContext());
    expect([...el.querySelectorAll('tr')].map((r) => r.style.height)).toEqual(['32px', '200px']);
    expect(el.querySelector('svg[data-pptx-table-borders]')?.getAttribute('width')).toBe('400');
  });
});

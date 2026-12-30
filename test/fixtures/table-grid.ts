import { parseXml } from '../../src/parser/XmlParser';
import { parseTableNode } from '../../src/model/nodes/TableNode';

export function tableGridXml({ rotation = 0, borders = true, merged = false } = {}) {
  const cell = (span = 1) =>
    `<a:tc${span > 1 ? ` gridSpan="${span}"` : ''}><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="2000" b="0"><a:latin typeface="Arial"/></a:rPr><a:t>Ag</a:t></a:r></a:p></a:txBody><a:tcPr marL="0" marR="0" marT="0" marB="0" anchor="ctr">${borders ? ['T', 'B', 'L', 'R'].map((side) => `<a:ln${side} w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln${side}>`).join('') : ''}</a:tcPr></a:tc>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="1" name="grid"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm rot="${rotation * 60000}"><a:off x="190500" y="190500"/><a:ext cx="1905000" cy="1104900"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="952500"/><a:gridCol w="952500"/></a:tblGrid><a:tr h="152400">${merged ? cell(2) + '<a:tc hMerge="1"><a:tcPr/></a:tc>' : cell() + cell()}</a:tr><a:tr h="952500">${cell()}${cell()}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
export function tableGrid(options: Parameters<typeof tableGridXml>[0] = {}) {
  return parseTableNode(
    parseXml(
      `<p:spTree xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${tableGridXml(options)}</p:spTree>`,
    ).child('graphicFrame'),
  );
}

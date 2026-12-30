#!/usr/bin/env python3
"""Create native table grid controls, without exporting or installing fonts.

Run with --output-dir under ignored agent-tmp or oracle-runtime. Existing source
material is preserved. Export source.pptx with installed PowerPoint for PNG/PDF
reference evidence. This observation matrix does not promote capability rank.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import MSO_VERTICAL_ANCHOR
from pptx.oxml.ns import qn
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def px(value):
    return Inches(value / 96)


def border(cell, side, width=1, color="FF0000", alpha=None, dash="solid", absent=False, cap="flat"):
    props = cell._tc.get_or_add_tcPr()
    name = "ln" + side
    for old in list(props):
        if old.tag == qn("a:" + name):
            props.remove(old)
    line = OxmlElement("a:" + name)
    line.set("w", str(Pt(width)))
    line.set("cap", cap)
    fill = OxmlElement("a:noFill" if absent else "a:solidFill")
    if not absent:
        rgb = OxmlElement("a:srgbClr")
        rgb.set("val", color)
        if alpha is not None:
            opacity = OxmlElement("a:alpha")
            opacity.set("val", str(alpha))
            rgb.append(opacity)
        fill.append(rgb)
    line.append(fill)
    pattern = OxmlElement("a:prstDash")
    pattern.set("val", dash)
    line.append(pattern)
    # CT_TableCellProperties requires line elements before its fill element.
    order = {qn("a:lnL"): 0, qn("a:lnR"): 1, qn("a:lnT"): 2, qn("a:lnB"): 3}
    index = next((i for i, child in enumerate(props)
                  if order.get(child.tag, 4) > order[line.tag]), len(props))
    props.insert(index, line)


def set_text(cell, size=20, bold=False):
    frame = cell.text_frame
    frame.clear()
    paragraph = frame.paragraphs[0]
    paragraph._p.get_or_add_pPr().set("fontAlgn", "ctr")
    paragraph.space_before = paragraph.space_after = Pt(0)
    run = paragraph.add_run()
    run.text = "Ag"
    run.font.name = "Arial"
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = RGBColor(0, 0, 0)


def generate(output):
    output.mkdir(parents=True, exist_ok=True)
    source = output / "source.pptx"
    if source.exists():
        raise FileExistsError(f"Preserving existing source: {source}")
    presentation = Presentation()
    presentation.slide_width, presentation.slide_height = px(1280), px(720)
    names = ["grow-first-row", "borderless-insets", "header-and-thick-border",
             "horizontal-merge", "vertical-merge", "shared-width-conflict",
             "transparent-border", "dashed-border"]
    cases = []
    for index, name in enumerate(names):
        if index % 4 == 0:
            slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        x, y = 50 + index % 2 * 630, 65 + (index % 4 // 2) * 330
        heights = [16, 100]
        if name in ("borderless-insets", "header-and-thick-border"):
            heights = [16, 32]
        table = slide.shapes.add_table(2, 2, px(x), px(y), px(400), px(sum(heights))).table
        table.first_row = False
        for row, height in zip(table.rows, heights):
            row.height = px(height)
        for r in range(2):
            for c in range(2):
                cell = table.cell(r, c)
                cell.margin_left = cell.margin_right = cell.margin_top = cell.margin_bottom = 0
                cell.vertical_anchor = MSO_VERTICAL_ANCHOR.MIDDLE
                cell.fill.solid()
                cell.fill.fore_color.rgb = RGBColor(245, 245, 245)
                if name == "borderless-insets":
                    cell.margin_top, cell.margin_bottom = px(4), px(6)
                    cell.margin_left, cell.margin_right = px(8), px(10)
                set_text(cell, 24 if r == 0 and name == "header-and-thick-border" else 20)
                for side in ["L", "R", "T", "B"]:
                    border(cell, side, width=3 if name == "header-and-thick-border" else 1,
                           absent=name == "borderless-insets",
                           alpha=50000 if name == "transparent-border" else None,
                           dash="dash" if name == "dashed-border" else "solid")
        if name == "horizontal-merge":
            table.cell(0, 0).merge(table.cell(0, 1))
            set_text(table.cell(0, 0))
        if name == "vertical-merge":
            table.cell(0, 0).merge(table.cell(1, 0))
            set_text(table.cell(0, 0))
        if name == "shared-width-conflict":
            for r in range(2):
                border(table.cell(r, 0), "R", width=3, color="0000FF")
                border(table.cell(r, 1), "L", width=1, color="00AA00")
        label = slide.shapes.add_textbox(px(x), px(y-30), px(400), px(25))
        label.text_frame.paragraphs[0].add_run().text = name
        label.text_frame.paragraphs[0].runs[0].font.size = Pt(12)
        cases.append(dict(name=name, slide=index//4+1, positionPx=[x,y], columnsPx=[200,200],
                          authoredRowsPx=heights))
    patterns = ["solid", "dot", "dash", "lgDash", "dashDot", "lgDashDot", "lgDashDotDot",
                "sysDot", "sysDash", "sysDashDot", "sysDashDotDot"]
    for group in ("patterns", "caps"):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        definitions = [(dash, "flat") for dash in patterns] if group == "patterns" else [
            (dash, cap) for dash in ("dot", "dash", "sysDot") for cap in ("flat", "rnd", "sq")]
        for index, (dash, cap) in enumerate(definitions):
            x, y = 20 + index % 3 * 415, 50 + index // 3 * 165
            table = slide.shapes.add_table(1, 1, px(x), px(y), px(350), px(100)).table
            table.first_row = False
            cell = table.cell(0, 0)
            cell.margin_left = cell.margin_right = cell.margin_top = cell.margin_bottom = 0
            cell.fill.solid()
            cell.fill.fore_color.rgb = RGBColor(245, 245, 245)
            for side in ("L", "R", "T", "B"):
                border(cell, side, width=2, dash=dash, cap=cap)
            label = slide.shapes.add_textbox(px(x), px(y-25), px(350), px(22))
            label.text_frame.paragraphs[0].add_run().text = f"{dash}/{cap}"
            label.text_frame.paragraphs[0].runs[0].font.size = Pt(12)
            cases.append(dict(name=f"{group}-{dash}-{cap}", slide=3 if group == "patterns" else 4,
                              positionPx=[x,y], columnsPx=[350], authoredRowsPx=[100],
                              dash=dash, cap=cap))
    presentation.save(source)
    result = dict(version=1, case="oracle-table-grid-controls", planningMode="observation-only",
                  sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(), cases=cases)
    (output / "cases.json").write_text(json.dumps(result, indent=2) + "\n")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    result = generate(args.output_dir)
    print(f"Generated {len(result['cases'])} table configurations: {args.output_dir}")

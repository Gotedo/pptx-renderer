#!/usr/bin/env python3
"""Generate diagnostic paragraph-edge controls for native PowerPoint export.

Top/bottom anchors, outer-spacing opt-outs, soft breaks and separate paragraphs
are exercised with two fonts. These controls do not promote capability rank.
"""

import argparse
import hashlib
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def px(value):
    return Inches(value / 96)


def generate(output):
    output.mkdir(parents=True, exist_ok=True)
    source = output / "source.pptx"
    if source.exists():
        raise SystemExit("Refusing to overwrite an existing native control source")
    presentation = Presentation()
    presentation.slide_width = px(1280)
    presentation.slide_height = px(720)
    cases = []
    matrix = product(["Arial", "Avenir Next LT Pro"], ["t", "b"], [False, True], [False, True])
    for index, (font, anchor, edges, soft) in enumerate(matrix):
        if index % 4 == 0:
            slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        x = 30 + index % 2 * 620
        y = 30 + index % 4 // 2 * 340
        shape = slide.shapes.add_textbox(px(x), px(y), px(580), px(280))
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame = shape.text_frame
        frame.word_wrap = True
        frame.auto_size = None
        frame.margin_left = frame.margin_right = px(10)
        frame.margin_top = frame.margin_bottom = px(5)
        body = frame._txBody.bodyPr
        body.set("anchor", anchor)
        body.set("spcFirstLastPara", "1" if edges else "0")
        body.append(OxmlElement("a:noAutofit"))
        for line in range(1 if soft else 4):
            paragraph = frame.paragraphs[0] if line == 0 else frame.add_paragraph()
            paragraph.space_before = paragraph.space_after = Pt(0)
            props = paragraph._p.get_or_add_pPr()
            spacing = OxmlElement("a:lnSpc")
            percentage = OxmlElement("a:spcPct")
            percentage.set("val", "150000")
            spacing.append(percentage)
            props.insert(0, spacing)
            paragraph.text = "AgQp\vAgQp\vAgQp\vAgQp" if soft else "AgQp"
            for run in paragraph.runs:
                run.font.name = font
                run.font.size = Pt(20)
                run.font.color.rgb = RGBColor(220, 20, 40)
            # Soft-break properties agree with the visible runs.
            for br in paragraph._p.findall(
                "{http://schemas.openxmlformats.org/drawingml/2006/main}br"
            ):
                run_props = OxmlElement("a:rPr")
                run_props.set("sz", "2000")
                latin = OxmlElement("a:latin")
                latin.set("typeface", font)
                run_props.append(latin)
                br.append(run_props)
        cases.append(dict(
            name=f"{font}-{anchor}-edges{edges}-soft{soft}",
            slide=index // 4 + 1,
            positionPx=[x, y], sizePx=[580, 280],
            font=font, anchor=anchor, edges=edges, soft=soft,
        ))
    presentation.save(source)
    metadata = dict(
        version=1, case="oracle-paragraph-edge-controls", planningMode="observation-only",
        sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(), cases=cases,
    )
    (output / "cases.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    result = generate(args.output_dir)
    print(f"Generated {len(result['cases'])} paragraph-edge controls: {args.output_dir}")

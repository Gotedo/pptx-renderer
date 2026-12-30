#!/usr/bin/env python3
"""Generate native controls for compact autofit paragraph struts.

The diagnostic matrix pairs Arial/Avenir, unscaled/shrinking text, compact/roomy
spacing and auto/base alignment. It does not promote capability rank.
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


def run_properties(tag, font):
    props = OxmlElement(tag)
    props.set("sz", "2800")
    props.set("b", "1")
    latin = OxmlElement("a:latin")
    latin.set("typeface", font)
    props.append(latin)
    return props


def generate(output):
    output.mkdir(parents=True, exist_ok=True)
    source = output / "source.pptx"
    if source.exists():
        raise SystemExit("Refusing to overwrite an existing native control source")
    presentation = Presentation()
    presentation.slide_width = px(1280)
    presentation.slide_height = px(720)
    cases = []
    matrix = product(["Arial", "Avenir Next LT Pro"], [100000, 55000], [110000, 150000], ["auto", "base"])
    for index, (font, scale, spacing, align) in enumerate(matrix):
        if index % 4 == 0:
            slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        x, y = 30 + index % 2 * 620, 30 + index % 4 // 2 * 340
        shape = slide.shapes.add_textbox(px(x), px(y), px(580), px(280))
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame = shape.text_frame
        frame.word_wrap = True
        frame.auto_size = None
        frame.margin_left = frame.margin_right = px(10)
        frame.margin_top = frame.margin_bottom = px(5)
        body = frame._txBody.bodyPr
        body.set("anchor", "t")
        body.set("spcFirstLastPara", "0")
        fitting = OxmlElement("a:normAutofit" if scale < 100000 else "a:noAutofit")
        if scale < 100000:
            fitting.set("fontScale", str(scale))
            fitting.set("lnSpcReduction", "20000")
        body.append(fitting)
        paragraph = frame.paragraphs[0]
        paragraph.text = "AAAA\vAgQp\vAAAA\vAgQp"
        paragraph.space_before = paragraph.space_after = Pt(0)
        props = paragraph._p.get_or_add_pPr()
        props.set("fontAlgn", align)
        line_spacing = OxmlElement("a:lnSpc")
        percentage = OxmlElement("a:spcPct")
        percentage.set("val", str(spacing))
        line_spacing.append(percentage)
        props.insert(0, line_spacing)
        props.append(run_properties("a:defRPr", font))
        for run in paragraph.runs:
            run.font.name = font
            run.font.size = Pt(28)
            run.font.bold = True
            run.font.color.rgb = RGBColor(220, 20, 40)
        for br in paragraph._p.findall("{http://schemas.openxmlformats.org/drawingml/2006/main}br"):
            br.append(run_properties("a:rPr", font))
        paragraph._p.append(run_properties("a:endParaRPr", font))
        cases.append(dict(
            name=f"{font}-{scale}-{spacing}-{align}", slide=index // 4 + 1,
            positionPx=[x, y], sizePx=[580, 280], font=font, scale=scale,
            spacing=spacing, align=align, text=["AAAA", "AgQp", "AAAA", "AgQp"],
        ))
    presentation.save(source)
    metadata = dict(
        version=1, case="oracle-compact-autofit-controls", planningMode="observation-only",
        sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(), cases=cases,
    )
    (output / "cases.json").write_text(json.dumps(metadata, indent=2) + "\n")
    return metadata


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    result = generate(args.output_dir)
    print(f"Generated {len(result['cases'])} compact-autofit controls: {args.output_dir}")

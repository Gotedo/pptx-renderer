#!/usr/bin/env python3
"""Generate the bounded native normAutofit glyph-size control (source only).

Export with installed PowerPoint to PNG/PDF for independent reference evidence.
The 100% fractional cases are diagnostic; the verified rounding fix is limited
to shrinking, at-least-one-point base glyphs. No fonts are included or installed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.text import MSO_AUTO_SIZE
from pptx.util import Inches, Pt


def px(value: float) -> int:
    return Inches(value / 96)


def add_text(slide, x: int, y: int, size: float, scale: int, *, reduction: int = 0,
             multiline: bool = False):
    shape = slide.shapes.add_textbox(px(x), px(y), px(380 if multiline else 580),
                                     px(300 if multiline else 130))
    frame = shape.text_frame
    frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = 0
    frame.word_wrap = False
    frame.auto_size = MSO_AUTO_SIZE.TEXT_TO_FIT_SHAPE
    auto = frame._txBody.bodyPr.find(
        "{http://schemas.openxmlformats.org/drawingml/2006/main}normAutofit")
    auto.set("fontScale", str(scale))
    if multiline:
        auto.set("lnSpcReduction", str(reduction))
    paragraph = frame.paragraphs[0]
    if multiline:
        paragraph.line_spacing = 1
        paragraph.space_after = Pt(0)
    for line in range(3 if multiline else 1):
        if line:
            paragraph.add_line_break()
        run = paragraph.add_run()
        run.text = "Ag"
        run.font.name = "Arial"
        run.font.size = Pt(size)
        run.font.color.rgb = RGBColor(0, 0, 0)


def generate(output: Path) -> dict:
    output.mkdir(parents=True, exist_ok=True)
    source = output / "source.pptx"
    if source.exists():
        raise FileExistsError(f"Preserving existing source: {source}")
    presentation = Presentation()
    presentation.slide_width, presentation.slide_height = px(1280), px(720)
    cases = []
    for number, scale in enumerate((100000, 55000, 92500), start=1):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        for index, size in enumerate((55, 36, 35, 19, 28, 20, 20.5, 10.25)):
            x, y = 30 + index % 2 * 620, 30 + index // 2 * 165
            add_text(slide, x, y, size, scale)
            cases.append(dict(slide=number, sourceSize=size, fontScale=scale,
                              position=[x, y], expectedScaled=size * scale / 100000))
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    for col, (size, scale) in enumerate(((55, 55000), (20, 92500), (35, 92500))):
        for row, reduction in enumerate((0, 20000)):
            x, y = 30 + col * 415, 30 + row * 340
            add_text(slide, x, y, size, scale, reduction=reduction, multiline=True)
            cases.append(dict(slide=4, sourceSize=size, fontScale=scale,
                              lnSpcReduction=reduction, position=[x, y],
                              expectedScaled=size * scale / 100000))
    presentation.save(source)
    manifest = dict(version=1, case="oracle-text-autofit-glyph-points",
                    planningMode="observation-only", sizePx=[1280, 720], cases=cases,
                    sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest())
    (output / "cases.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    result = generate(args.output_dir)
    print(f"Generated {len(result['cases'])} autofit configurations: {args.output_dir}")

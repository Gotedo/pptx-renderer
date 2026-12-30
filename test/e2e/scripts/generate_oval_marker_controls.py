#!/usr/bin/env python3
"""Generate the bounded oval line-end matrix used for native geometry review.

This writes source material only. Export with installed PowerPoint to obtain
native PNG/PDF references; generated volume must not promote capability rank.
Run from any directory with the E2E virtualenv and --output-dir pointing to an
ignored oracle-runtime or agent-tmp directory. Existing sources are preserved.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_AUTO_SHAPE_TYPE, MSO_CONNECTOR
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def px(value: float) -> int:
    return Inches(value / 96)


def add_connector(shapes, x: int, y: int, point_width: float, width: str, length: str,
                  *, span: int = 200, both: bool = True):
    shape = shapes.add_connector(MSO_CONNECTOR.STRAIGHT, px(x), px(y), px(x + span), px(y))
    shape.line.width = Pt(point_width)
    shape.line.color.rgb = RGBColor(220, 20, 40)
    line = shape._element.spPr.get_or_add_ln()
    for name in ("headEnd", "tailEnd") if both else ("headEnd",):
        end = OxmlElement("a:" + name)
        end.set("type", "oval")
        end.set("w", width)
        end.set("len", length)
        line.append(end)
    return shape


def generate(output: Path) -> dict:
    output.mkdir(parents=True, exist_ok=True)
    source = output / "source.pptx"
    if source.exists():
        raise FileExistsError(f"Preserving existing source: {source}")
    presentation = Presentation()
    presentation.slide_width, presentation.slide_height = px(1280), px(720)
    cases = []
    for slide_number, point_width in enumerate((0.75, 2, 6), start=1):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        for row, width in enumerate(("sm", "med", "lg")):
            for col, length in enumerate(("sm", "med", "lg")):
                x, y = 100 + col * 400, 120 + row * 220
                add_connector(slide.shapes, x, y, point_width, width, length)
                cases.append(dict(slide=slide_number, pointWidth=point_width, w=width,
                                  len=length, start=[x, y], end=[x + 200, y]))
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    for col, point_width in enumerate((0.75, 6)):
        group = slide.shapes.add_group_shape()
        bounds = group.shapes.add_shape(MSO_AUTO_SHAPE_TYPE.RECTANGLE, 0, 0, px(160), px(160))
        bounds.fill.background()
        bounds.line.fill.background()
        add_connector(group.shapes, 30, 70, point_width, "lg", "sm", span=100, both=False)
        group.left, group.top = px(100 + col * 600), px(100)
        group.width, group.height = px(320), px(320)
        cases.append(dict(slide=4, pointWidth=point_width, w="lg", len="sm", groupScale=2,
                          start=[160 + col * 600, 240], end=[360 + col * 600, 240]))
    presentation.save(source)
    manifest = dict(version=1, case="oracle-line-end-oval-matrix", planningMode="observation-only",
                    sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(),
                    sizePx=[1280, 720], cases=cases)
    (output / "cases.json").write_text(json.dumps(manifest, indent=2) + "\n")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    result = generate(args.output_dir)
    print(f"Generated {len(result['cases'])} marker configurations on four slides: {args.output_dir}")

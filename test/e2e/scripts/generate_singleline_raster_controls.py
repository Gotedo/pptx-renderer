"""Generate independent default single-line glyph and frame controls.

Export source.pptx directly through PowerPoint before comparing the renderer.
No font binaries or native reference images belong in the tracked repository.
"""
from __future__ import annotations

import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Emu, Pt


def generate(output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    if (output / 'source.pptx').exists() or (output / 'cases.json').exists():
        raise FileExistsError(f'Preserving existing source and metadata in {output}')
    deck = Presentation()
    deck.slide_width, deck.slide_height = Emu(1280 * 9525), Emu(720 * 9525)
    cases = []
    matrix = product(
        ['Arial', 'Avenir Next LT Pro'], [20, 36], [False, True],
        ['t', 'ctr', 'b'], ['l', 'ctr', 'r'], [0, 1200],
    )
    for index, (family, points, bold, anchor, alignment, kerning) in enumerate(matrix):
        if index % 12 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        # Both horizontal phases recur at every anchor, weight and alignment.
        # Kerning columns have different phases; use the separate font-origin
        # matrix when isolating kerning from horizontal phase.
        phase = .13 if index % 2 == 0 else .63
        x, y = 30 + 620 * (index % 2) + phase, 15 + 115 * (index % 12 // 2) + .17
        shape = slide.shapes.add_textbox(
            Emu(round(x * 9525)), Emu(round(y * 9525)), Emu(580 * 9525), Emu(90 * 9525),
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        shape.line.fill.background()
        shape._element.spPr.append(OxmlElement('a:effectLst'))
        frame = shape.text_frame
        frame.auto_size, frame.word_wrap = None, False
        frame.margin_left = frame.margin_right = Emu(round(9.6 * 9525))
        frame.margin_top = frame.margin_bottom = Emu(round(4.8 * 9525))
        frame._txBody.bodyPr.set('anchor', anchor)
        frame._txBody.bodyPr.set('spcFirstLastPara', '0')
        frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
        paragraph = frame.paragraphs[0]
        paragraph.space_before = paragraph.space_after = Pt(0)
        properties = paragraph._p.get_or_add_pPr()
        properties.set('algn', alignment)
        properties.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', str(points * 100))
        default.set('b', '1' if bold else '0')
        default.set('kern', str(kerning))
        latin = OxmlElement('a:latin')
        latin.set('typeface', family)
        default.append(latin)
        properties.append(default)
        run = paragraph.add_run()
        run.text = 'DYNAMICS AV HH'
        run.font.name, run.font.size = family, Pt(points)
        run.font.bold, run.font.italic = bold, False
        run.font.color.rgb = RGBColor(220, 20, 40)
        run._r.get_or_add_rPr().set('kern', str(kerning))
        run._r.get_or_add_rPr().append(OxmlElement('a:effectLst'))
        cases.append(dict(
            name=f'{family}-{points}-b{bold}-{anchor}-{alignment}-k{kerning}',
            slide=index // 12 + 1, family=family, points=points, bold=bold,
            anchor=anchor, alignment=alignment, kerning=kerning,
            positionPx=[x, y], sizePx=[580, 90],
        ))
    deck.save(output / 'source.pptx')
    (output / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only',
        purpose='Independent default single-line raster/advance/anchor controls',
        nativeDpi=96, cases=cases,
    ), indent=2) + '\n', encoding='utf-8')
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

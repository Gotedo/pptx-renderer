"""Generate native mixed symbol/Latin paragraph line-cell controls."""
from __future__ import annotations

import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def generate(output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    if (output / 'source.pptx').exists():
        raise FileExistsError(f'Refusing to overwrite {output / "source.pptx"}')
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = []
    matrix = product(
        ['Arial', 'Calibri', 'Trebuchet MS', 'Segoe UI'],
        [20, 30],
        ['t', 'ctr', 'b'],
        ['symbol-first', 'symbol-last'],
        ['single', 'first', 'last'],
    )
    for i, (family, points, anchor, order, position) in enumerate(matrix):
        if i % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30.13 + i % 2 * 620, 25.17 + (i % 4 // 2) * 350
        width, height = 580, 280
        shape = slide.shapes.add_textbox(
            Inches(x / 96), Inches(y / 96), Inches(width / 96), Inches(height / 96),
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = False
        frame.margin_left = frame.margin_right = Inches(9.6 / 96)
        frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
        frame._txBody.bodyPr.set('anchor', anchor)
        frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
        rows = [True] if position == 'single' else (
            [True, False] if position == 'first' else [False, True]
        )
        for j, symbols in enumerate(rows):
            paragraph = frame.paragraphs[0] if j == 0 else frame.add_paragraph()
            paragraph.space_before = paragraph.space_after = Pt(0)
            paragraph.line_spacing = 1.1
            properties = paragraph._p.get_or_add_pPr()
            properties.set('algn', 'l')
            properties.append(OxmlElement('a:buNone'))
            default = OxmlElement('a:defRPr')
            default.set('sz', str(points * 100))
            latin = OxmlElement('a:latin')
            latin.set('typeface', family)
            default.append(latin)
            properties.append(default)
            sequence = ['symbol', 'latin'] if order == 'symbol-first' else ['latin', 'symbol']
            for kind in sequence if symbols else ['latin']:
                run = paragraph.add_run()
                run.text = '\uf0e8' if kind == 'symbol' else 'HIgp'
                run.font.name = family
                run.font.size = Pt(points)
                run.font.bold = False
                run.font.italic = False
                run.font.color.rgb = RGBColor(220, 20, 40)
                if kind == 'symbol':
                    symbol = OxmlElement('a:sym')
                    symbol.set('typeface', 'Wingdings')
                    run._r.get_or_add_rPr().append(symbol)
        cases.append(dict(
            name=f'{family}-{points}-{anchor}-{order}-{position}',
            slide=i // 4 + 1, family=family, points=points, anchor=anchor,
            order=order, position=position, positionPx=[x, y], sizePx=[width, height],
        ))
    deck.save(output / 'source.pptx')
    (output / 'cases.json').write_text(
        json.dumps(dict(planningMode='observation-only', cases=cases), indent=2),
        encoding='utf-8',
    )
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

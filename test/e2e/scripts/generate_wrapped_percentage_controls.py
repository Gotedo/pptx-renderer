"""Generate native percentage baseline controls across physical lines and anchors."""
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
        raise FileExistsError(f'Preserving existing source: {output / "source.pptx"}')
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = []
    matrix = product(['Arial', 'Avenir Next LT Pro', 'Trebuchet MS', 'Segoe UI'],
                     [110000, 150000], ['t', 'ctr', 'b'],
                     ['wrap', 'soft', 'paragraph'], [False, True])
    for i, (family, percentage, anchor, mode, bold) in enumerate(matrix):
        if i % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30.13 + i % 2 * 620, (25.17 if i % 4 < 2 else 375.63)
        width, height, points = 580, 320, 36
        shape = slide.shapes.add_textbox(
            Inches(x / 96), Inches(y / 96), Inches(width / 96), Inches(height / 96),
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        shape._element.spPr.append(OxmlElement('a:effectLst'))
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = mode == 'wrap'
        frame.margin_left = frame.margin_right = Inches(9.6 / 96)
        frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
        frame._txBody.bodyPr.set('anchor', anchor)
        frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))

        def style(paragraph):
            paragraph.space_before = paragraph.space_after = Pt(0)
            properties = paragraph._p.get_or_add_pPr()
            properties.set('algn', 'ctr')
            spacing, percent = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            percent.set('val', str(percentage))
            spacing.append(percent)
            properties.insert(0, spacing)
            properties.append(OxmlElement('a:buNone'))
            default = OxmlElement('a:defRPr')
            default.set('sz', str(points * 100))
            default.set('b', '1' if bold else '0')
            default.set('i', '0')
            latin = OxmlElement('a:latin')
            latin.set('typeface', family)
            default.append(latin)
            properties.append(default)

        rows = ['HIgp ONE HIgp TWO', 'HIgp SIX HIgp TEN', 'HIgp TOP HIgp END']
        paragraph = frame.paragraphs[0]
        style(paragraph)
        for j, text in enumerate(rows if mode != 'wrap' else [' '.join(rows)]):
            if j:
                if mode == 'paragraph':
                    paragraph = frame.add_paragraph()
                    style(paragraph)
                else:
                    paragraph.add_line_break()
            run = paragraph.add_run()
            run.text = text
            run.font.name = family
            run.font.size = Pt(points)
            run.font.bold = bold
            run.font.italic = False
            run.font.color.rgb = RGBColor(220, 20, 40)
        cases.append(dict(
            name=f'{family}-{percentage}-{anchor}-{mode}-b{bold}', slide=i // 4 + 1,
            family=family, points=points, percentage=percentage, anchor=anchor,
            mode=mode, bold=bold, positionPx=[x, y], sizePx=[width, height],
        ))
    deck.save(output / 'source.pptx')
    (output / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only', cases=cases,
    ), indent=2), encoding='utf-8')
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

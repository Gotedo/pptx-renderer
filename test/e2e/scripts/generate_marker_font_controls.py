"""Observe automatic-number and character-marker font inheritance."""
import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def generate(out):
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / 'source.pptx').exists(), 'Refuse to overwrite native controls'
    deck = Presentation()
    deck.slide_width = Inches(1280 / 96)
    deck.slide_height = Inches(720 / 96)
    cases = []
    options = product(['Arial', 'Avenir Next LT Pro Light'],
                      [None, '+mj-lt', '+mn-lt', 'Arial', 'Courier New', 'Times New Roman'],
                      ['number', 'character'], [False, True])
    for index, (family, bullet_font, kind, bold) in enumerate(options):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30 + index % 2 * 620, 25 + (index % 4 // 2) * 350
        shape = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96),
                                         Inches(580 / 96), Inches(300 / 96))
        shape.name = f'marker-font-{index + 1}'
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = True
        frame.margin_left = frame.margin_right = Inches(10 / 96)
        frame.margin_top = frame.margin_bottom = Inches(5 / 96)
        frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
        paragraph = frame.paragraphs[0]
        paragraph.space_before = paragraph.space_after = Pt(0)
        props = paragraph._p.get_or_add_pPr()
        props.set('marL', str(96 * 9525))
        props.set('indent', str(-96 * 9525))
        if bullet_font:
            font = OxmlElement('a:buFont')
            font.set('typeface', bullet_font)
            props.append(font)
        bullet = OxmlElement('a:buAutoNum' if kind == 'number' else 'a:buChar')
        bullet.set('type' if kind == 'number' else 'char',
                   'arabicParenR' if kind == 'number' else 'o')
        props.append(bullet)
        default = OxmlElement('a:defRPr')
        default.set('sz', '2400')
        default.set('b', '0')
        font = OxmlElement('a:latin')
        font.set('typeface', 'Arial')
        default.append(font)
        props.append(default)
        run = paragraph.add_run()
        run.text = 'AgQp native marker'
        run.font.name = family
        run.font.size = Pt(24)
        run.font.bold = bold
        run.font.color.rgb = RGBColor(220, 20, 40)
        cases.append(dict(name=f'{family}-{bullet_font}-{kind}-bold{bold}',
                          slide=index // 4 + 1, positionPx=[x, y], sizePx=[580, 300],
                          family=family, bulletFont=bullet_font, kind=kind, bold=bold))
    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(
        dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'{len(cases)} observations on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

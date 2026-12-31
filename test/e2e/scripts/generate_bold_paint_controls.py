"""Separate native synthetic-bold stroke coverage from glyph size and placement."""
import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def generate(out: Path):
    out.mkdir(parents=True, exist_ok=True)
    if (out / 'source.pptx').exists():
        raise FileExistsError('Refuse to overwrite native controls')
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = []
    options = product(['Avenir Next LT Pro Light', 'Lucida Calligraphy'],
                      [18, 36, 96], ['H', 'HIgp'], [False, True])
    for index, (family, size, sample, bold) in enumerate(options):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30.13 + index % 2 * 620, 25.17 + (index % 4 // 2) * 350
        shape = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96),
                                        Inches(580 / 96), Inches(280 / 96))
        shape.name = f'bold-paint-{index + 1}'
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = False
        frame.margin_left = frame.margin_right = Inches(9.6 / 96)
        frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
        frame._txBody.bodyPr.set('anchor', 't')
        frame._txBody.bodyPr.set('spcFirstLastPara', '1')
        frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
        paragraph = frame.paragraphs[0]
        paragraph.space_before = paragraph.space_after = Pt(0)
        props = paragraph._p.get_or_add_pPr()
        props.set('fontAlgn', 'base')
        spacing = props.get_or_add_lnSpc()
        percentage = OxmlElement('a:spcPct')
        percentage.set('val', '110000')
        spacing.append(percentage)
        props.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', str(size * 100))
        default.set('b', '1' if bold else '0')
        default.set('i', '0')
        latin = OxmlElement('a:latin')
        latin.set('typeface', family)
        default.append(latin)
        props.append(default)
        run = paragraph.add_run()
        run.text = sample
        run.font.name, run.font.size = family, Pt(size)
        run.font.bold, run.font.italic = bold, False
        run.font.color.rgb = RGBColor(220, 20, 40)
        cases.append(dict(name=shape.name, slide=index // 4 + 1, family=family,
                          size=size, bold=bold, text=sample, positionPx=[x, y],
                          sizePx=[580, 280], marginsPx=[9.6, 4.8, 9.6, 4.8]))
    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(
        dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'{len(cases)} controls on {len(deck.slides)} pages')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

"""Native observations for repeated spaces and automatic line boundaries."""
import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


FONTS = [('Avenir Next LT Pro', 36, True), ('Arial', 24, False)]
VARIANTS = ['nowrap', 'overflow', 'shrink', 'group', 'leading', 'trailing',
            'softbreak', 'adjacent', 'nbsp', 'tabs', 'narrow', 'multiline']


def generate(out):
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / 'source.pptx').exists(), 'Refuse to overwrite native controls'
    deck = Presentation()
    deck.slide_width = Inches(1280 / 96)
    deck.slide_height = Inches(720 / 96)
    cases = [dict(font=font, size=size, bold=bold, alignment=alignment,
                  spaces=spaces, variant='ordinary')
             for (font, size, bold), alignment, spaces in
             product(FONTS, ['l', 'ctr', 'r', 'just'], [1, 2, 6])]
    for font, size, bold in FONTS:
        for variant in VARIANTS:
            cases.append(dict(font=font, size=size, bold=bold, alignment='ctr',
                              spaces=2, variant=variant))

    for index, case in enumerate(cases):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30 + index % 2 * 620, 25 + (index % 4 // 2) * 350
        variant = case['variant']
        parent = slide.shapes.add_group_shape() if variant == 'group' else slide.shapes
        shapes = parent.shapes if variant == 'group' else parent
        width = 200 if variant == 'narrow' else 390
        shape = shapes.add_textbox(Inches(x / 96), Inches(y / 96),
                                   Inches(width / 96), Inches(310 / 96))
        shape.name = f'space-control-{index + 1}'
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        text_frame = shape.text_frame
        text_frame.auto_size = None
        text_frame.word_wrap = variant != 'nowrap'
        text_frame.margin_left = text_frame.margin_right = Inches(9.6 / 96)
        text_frame.margin_top = text_frame.margin_bottom = Inches(4.8 / 96)
        body = text_frame._txBody.bodyPr
        body.set('horzOverflow', 'overflow' if variant == 'overflow' else 'clip')
        fit = OxmlElement('a:normAutofit' if variant == 'shrink' else 'a:noAutofit')
        if variant == 'shrink':
            fit.set('fontScale', '90000')
        body.append(fit)

        text = 'ALPHA BETA' + ' ' * case['spaces'] + 'OMEGA GAMMA'
        if variant == 'leading':
            text = '    ALPHA BETA OMEGA'
        if variant == 'trailing':
            text = 'ALPHA BETA OMEGA    '
        if variant == 'softbreak':
            text = 'ALPHA  BETA\v  OMEGA  GAMMA'
        if variant == 'nbsp':
            text = 'ALPHA BETA\u00a0\u00a0OMEGA GAMMA'
        if variant == 'tabs':
            text = 'ALPHA\tBETA  OMEGA'
        if variant == 'multiline':
            text += '\nDELTA  EPSILON'

        for paragraph_index, paragraph_text in enumerate(text.split('\n')):
            paragraph = (text_frame.paragraphs[0] if paragraph_index == 0
                         else text_frame.add_paragraph())
            props = paragraph._p.get_or_add_pPr()
            props.set('algn', case['alignment'])
            line, percentage = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            percentage.set('val', '150000')
            line.append(percentage)
            props.append(line)
            paragraph.space_before = paragraph.space_after = Pt(0)
            props.append(OxmlElement('a:buNone'))
            default = OxmlElement('a:defRPr')
            default.set('sz', str(case['size'] * 100))
            props.append(default)
            parts = (['ALPHA BETA ', ' ', 'OMEGA GAMMA'] if variant == 'adjacent'
                     else paragraph_text.split('\v'))
            for run_index, part in enumerate(parts):
                if run_index and variant == 'softbreak':
                    paragraph.add_line_break()
                run = paragraph.add_run()
                run.text = part
                run.font.name = case['font']
                run.font.size = Pt(case['size'])
                run.font.bold = case['bold']
                run.font.color.rgb = RGBColor(220, 20, 40)
                run._r.get_or_add_rPr().set('kern', '1200')
        if variant == 'group':
            parent.width = round(parent.width * .9)
        case.update(name=f"{case['font']}-{case['alignment']}-{case['spaces']}-{variant}",
                    slide=index // 4 + 1, positionPx=[x, y], sizePx=[width, 310], text=text)

    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(
        dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'{len(cases)} native whitespace controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

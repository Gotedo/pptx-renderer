"""Observe native fallback faces for precomposed fraction characters."""
import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


FONTS = ['Avenir Next LT Pro', 'Avenir Next LT Pro Light', 'Arial', 'Trebuchet MS']
SAMPLES = ['ALPHA ⅛ BETA', '⅓ + ⅔', '¼ ½ ¾', 'ALPHA BETA']
VARIANTS = ['narrow', 'nowrap', 'shrink', 'group', 'softbreak', 'adjacent',
            'mixed-size', 'baseline']


def generate(out, space_first_last_para=False):
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / 'source.pptx').exists(), 'Refuse to overwrite native controls'
    deck = Presentation()
    deck.slide_width = Inches(1280 / 96)
    deck.slide_height = Inches(720 / 96)
    cases = [dict(font=font, size=size, bold=style == 'bold', italic=style == 'italic',
                  text=text, variant='ordinary')
             for font, size, style, text in
             product(FONTS, [24, 36], ['regular', 'bold', 'italic'], SAMPLES)]
    for variant in VARIANTS:
        cases.append(dict(font='Avenir Next LT Pro', size=36, bold=True, italic=False,
                          text='ALPHA ⅛ BETA ⅓', variant=variant))

    for index, case in enumerate(cases):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30 + index % 2 * 620, 25 + (index % 4 // 2) * 350
        variant = case['variant']
        group = slide.shapes.add_group_shape() if variant == 'group' else None
        shapes = group.shapes if group else slide.shapes
        width = 300 if variant == 'narrow' else 580
        shape = shapes.add_textbox(Inches(x / 96), Inches(y / 96),
                                   Inches(width / 96), Inches(300 / 96))
        shape.name = f'fraction-control-{index + 1}'
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = variant != 'nowrap'
        frame.margin_left = frame.margin_right = Inches(9.6 / 96)
        frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
        fit = OxmlElement('a:normAutofit' if variant == 'shrink' else 'a:noAutofit')
        if variant == 'shrink':
            fit.set('fontScale', '90000')
        frame._txBody.bodyPr.append(fit)
        if space_first_last_para:
            frame._txBody.bodyPr.set('spcFirstLastPara', '1')
        paragraph = frame.paragraphs[0]
        props = paragraph._p.get_or_add_pPr()
        props.set('algn', 'ctr')
        paragraph.space_before = paragraph.space_after = Pt(0)
        # Use the schema-aware insertion helper: lnSpc must precede spcBef/Aft.
        line, percentage = props.get_or_add_lnSpc(), OxmlElement('a:spcPct')
        percentage.set('val', '150000')
        line.append(percentage)
        props.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', str(case['size'] * 100))
        props.append(default)
        parts = (['ALPHA ', '⅛', ' BETA ', '⅓']
                 if variant in ['adjacent', 'mixed-size', 'baseline'] else [case['text']])
        if variant == 'softbreak':
            parts = ['ALPHA ⅛', 'BETA ⅓']
        for run_index, text in enumerate(parts):
            if run_index and variant == 'softbreak':
                paragraph.add_line_break()
            run = paragraph.add_run()
            run.text = text
            run.font.name = case['font']
            run.font.size = Pt(24 if variant == 'mixed-size' and run_index == 1 else case['size'])
            run.font.bold = case['bold']
            run.font.italic = case['italic']
            run.font.color.rgb = RGBColor(220, 20, 40)
            run_props = run._r.get_or_add_rPr()
            run_props.set('kern', '1200')
            if variant == 'baseline' and run_index == 1:
                run_props.set('baseline', '30000')
        if group:
            group.width = round(group.width * .9)
        case.update(name=f"{case['font']}-{case['size']}-b{case['bold']}-i{case['italic']}-{index + 1}",
                    slide=index // 4 + 1, positionPx=[x, y], sizePx=[width, 300])

    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(
        dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'{len(cases)} controls on {len(deck.slides)} pages')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--space-first-last-para', action='store_true')
    args = parser.parse_args()
    generate(args.output, args.space_first_last_para)

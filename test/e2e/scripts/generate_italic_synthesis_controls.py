"""Bounded native observations for intrinsic-italic font synthesis."""
import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


VARIANTS = ['narrow', 'nowrap', 'group', 'table', 'shrink', 'grow',
            'point-spacing', 'percentage-spacing', 'multi-paragraph',
            'adjacent', 'underline', 'soft-break']


def generate(out):
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / 'source.pptx').exists(), 'Refuse to overwrite native controls'
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = [dict(family=family, size=size, bold=bold, italic=italic, variant='ordinary')
             for family, size, bold, italic in product(
                 ['Lucida Calligraphy', 'Arial', 'Trebuchet MS'],
                 [12, 22, 36], [False, True], [False, True])]
    cases += [dict(family='Lucida Calligraphy', size=22, bold=False, italic=True,
                   variant=variant) for variant in VARIANTS]
    for index, case in enumerate(cases):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30 + index % 2 * 620, 25 + (index % 4 // 2) * 350
        variant = case['variant']
        width = 210 if variant in ['narrow', 'nowrap'] else 580
        group = slide.shapes.add_group_shape() if variant == 'group' else None
        shapes = group.shapes if group else slide.shapes
        args = [Inches(x / 96), Inches(y / 96), Inches(width / 96), Inches(300 / 96)]
        if variant == 'table':
            table = shapes.add_table(1, 1, *args).table
            cell = table.cell(0, 0)
            frame, fill = cell.text_frame, cell.fill
        else:
            shape = shapes.add_textbox(*args)
            frame, fill = shape.text_frame, shape.fill
        fill.solid()
        fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame.auto_size = None
        frame.word_wrap = variant != 'nowrap'
        frame.margin_left = frame.margin_right = Inches(9.6 / 96)
        frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
        fit = OxmlElement('a:normAutofit' if variant == 'shrink' else
                         'a:spAutoFit' if variant == 'grow' else 'a:noAutofit')
        if variant == 'shrink':
            fit.set('fontScale', '90000')
        frame._txBody.bodyPr.append(fit)
        for paragraph_index in range(2 if variant == 'multi-paragraph' else 1):
            paragraph = frame.add_paragraph() if paragraph_index else frame.paragraphs[0]
            paragraph.space_before = paragraph.space_after = Pt(0)
            if variant == 'point-spacing':
                paragraph.line_spacing = Pt(40)
            elif variant == 'percentage-spacing':
                paragraph.line_spacing = 1.5
            props = paragraph._p.get_or_add_pPr()
            props.append(OxmlElement('a:buNone'))
            parts = ['AgQp ', 'native ', 'letters'] if variant == 'adjacent' else ['AgQp native letters']
            if variant == 'soft-break':
                parts = ['AgQp native', 'letters']
            for run_index, text in enumerate(parts):
                if run_index and variant == 'soft-break':
                    paragraph.add_line_break()
                run = paragraph.add_run()
                run.text = text
                run.font.name, run.font.size = case['family'], Pt(case['size'])
                run.font.bold, run.font.italic = case['bold'], case['italic']
                run.font.underline = variant == 'underline'
                run.font.color.rgb = RGBColor(220, 20, 40)
                run._r.get_or_add_rPr().set('kern', '1200')
        if group:
            group.width = round(group.width * .9)
        case.update(name=f"italic-synthesis-{index + 1}", slide=index // 4 + 1,
                    positionPx=[x, y], sizePx=[width, 300])
    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(
        dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'{len(cases)} observations on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

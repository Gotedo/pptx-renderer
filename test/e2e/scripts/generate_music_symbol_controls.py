"""Observe fallback for isolated musical symbols, not melodies or score excerpts."""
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
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = [dict(font=font, size=size, bold=bold, italic=False,
                  text=f'A {symbol} V', variant=variant)
             for font, size, bold, symbol, variant in product(
                 ['Arial', 'Trebuchet MS'], [20, 28], [False, True],
                 ['\U0001d10b', '\U0001d10c', '\U0001d11e'], ['shape', 'group', 'table'])]
    for variant in ['nowrap', 'narrow', 'adjacent', 'shrink', 'softbreak',
                    'mixed-size', 'baseline', 'multipara']:
        cases.append(dict(font='Arial', size=20, bold=False, italic=False,
                          text='A \U0001d10b V', variant=variant))
    for index, case in enumerate(cases):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30.13 + index % 2 * 620, 25.17 + (index % 4 // 2) * 350
        variant = case['variant']
        width, height = (55 if variant == 'narrow' else 580), 150
        group = slide.shapes.add_group_shape() if variant == 'group' else None
        shapes = group.shapes if group is not None else slide.shapes
        if variant == 'table':
            shape = shapes.add_table(1, 1, Inches(x / 96), Inches(y / 96),
                                     Inches(width / 96), Inches(height / 96))
            cell = shape.table.cell(0, 0)
            frame, fill = cell.text_frame, cell.fill
            cell.margin_left = cell.margin_right = Inches(9.6 / 96)
            cell.margin_top = cell.margin_bottom = Inches(4.8 / 96)
            cell._tc.get_or_add_tcPr().set('anchor', 'ctr')
        else:
            shape = shapes.add_textbox(Inches(x / 96), Inches(y / 96),
                                        Inches(width / 96), Inches(height / 96))
            frame, fill = shape.text_frame, shape.fill
            frame.margin_left = frame.margin_right = Inches(9.6 / 96)
            frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
            frame._txBody.bodyPr.set('anchor', 'ctr')
        shape.name = f'music-symbol-control-{index + 1}'
        fill.solid()
        fill.fore_color.rgb = RGBColor(245, 245, 245)
        frame.auto_size = None
        frame.word_wrap = variant != 'nowrap'
        fit = OxmlElement('a:normAutofit' if variant == 'shrink' else 'a:noAutofit')
        if variant == 'shrink':
            fit.set('fontScale', '90000')
        frame._txBody.bodyPr.append(fit)
        paragraph = frame.paragraphs[0]
        props = paragraph._p.get_or_add_pPr()
        props.set('fontAlgn', 'base')
        paragraph.space_before = paragraph.space_after = Pt(0)
        props.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', str(case['size'] * 100))
        props.append(default)
        parts = ['A ', '\U0001d10b', ' V'] if variant in ['adjacent', 'mixed-size', 'baseline'] else [case['text']]
        if variant in ['softbreak', 'multipara']:
            parts = ['A \U0001d10b', 'V \U0001d10b']
        for run_index, text in enumerate(parts):
            if run_index and variant == 'softbreak':
                paragraph.add_line_break()
            if run_index and variant == 'multipara':
                paragraph = frame.add_paragraph()
                paragraph._p.get_or_add_pPr().set('fontAlgn', 'base')
                paragraph.space_before = paragraph.space_after = Pt(0)
            run = paragraph.add_run()
            run.text = text
            run.font.name = case['font']
            run.font.size = Pt(14 if variant == 'mixed-size' and run_index == 1 else case['size'])
            run.font.bold, run.font.italic = case['bold'], False
            run.font.color.rgb = RGBColor(220, 20, 40)
            props = run._r.get_or_add_rPr()
            props.set('kern', '1200')
            if variant == 'baseline' and run_index == 1:
                props.set('baseline', '30000')
        case.update(name=shape.name, slide=index // 4 + 1,
                    positionPx=[x, y], sizePx=[width, height])
    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(
        dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'{len(cases)} controls on {len(deck.slides)} pages')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

"""Observe native table text baselines independently of minimum row growth."""
import argparse
import json
from copy import deepcopy
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def generate(out, sizes=None, font_align=None, families=None, anchors=None,
             uniform_paragraph=False):
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / 'source.pptx').exists(), 'Refuse to overwrite native controls'
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = []
    alignments = ([font_align] if isinstance(font_align, str) else font_align) or [None]
    options = product(families or ['Arial', 'Segoe UI', 'Avenir Next LT Pro Light', 'Trebuchet MS'],
                      sizes or [20, 24], anchors or ['t', 'ctr', 'b'],
                      [False, True], [1, 2], alignments)
    for index, (family, size, anchor, bold, lines, alignment) in enumerate(options):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30.13 + index % 2 * 620, 25.17 + (index % 4 // 2) * 350
        table = slide.shapes.add_table(1, 1, Inches(x / 96), Inches(y / 96),
                                       Inches(580 / 96), Inches(150 / 96)).table
        cell = table.cell(0, 0)
        cell.fill.solid()
        cell.fill.fore_color.rgb = RGBColor(245, 245, 245)
        cell.margin_left = cell.margin_right = Inches(9.6 / 96)
        cell.margin_top, cell.margin_bottom = Inches(4.8 / 96), Inches(7.2 / 96)
        cell._tc.get_or_add_tcPr().set('anchor', anchor)
        frame = cell.text_frame
        frame.auto_size = None
        frame.word_wrap = True
        frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
        paragraph = frame.paragraphs[0]
        paragraph.space_before = paragraph.space_after = Pt(0)
        props = paragraph._p.get_or_add_pPr()
        if alignment:
            props.set('fontAlgn', alignment)
        props.append(OxmlElement('a:buNone'))
        default_run = None
        if uniform_paragraph:
            default_run = OxmlElement('a:defRPr')
            default_run.set('sz', str(size * 100))
            default_run.set('b', '1' if bold else '0')
            default_run.set('i', '0')
            latin = OxmlElement('a:latin')
            latin.set('typeface', family)
            default_run.append(latin)
            props.append(default_run)
        for line in range(lines):
            if line:
                paragraph.add_line_break()
                if default_run is not None:
                    break_run = deepcopy(default_run)
                    break_run.tag = OxmlElement('a:rPr').tag
                    paragraph._p[-1].append(break_run)
            run = paragraph.add_run()
            run.text = 'AgQp native baseline'
            run.font.name, run.font.size = family, Pt(size)
            run.font.bold, run.font.italic = bold, False
            run.font.color.rgb = RGBColor(220, 20, 40)
            run._r.get_or_add_rPr().set('kern', '1200')
        if default_run is not None:
            terminal = deepcopy(default_run)
            terminal.tag = OxmlElement('a:endParaRPr').tag
            paragraph._p.append(terminal)
        cases.append(dict(name=f'table-baseline-{index + 1}', slide=index // 4 + 1,
                          positionPx=[x, y], sizePx=[580, 150], family=family,
                          size=size, anchor=anchor, bold=bold, lines=lines,
                          marginsPx=dict(left=9.6, right=9.6, top=4.8, bottom=7.2)))
        if alignment:
            cases[-1]['fontAlign'] = alignment
        if uniform_paragraph:
            cases[-1]['uniformParagraph'] = True
    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(
        dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'{len(cases)} observations on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--font-size', type=int, action='append', choices=range(1, 97))
    parser.add_argument('--font-align', choices=['auto', 'base', 't', 'ctr', 'b'], action='append')
    parser.add_argument('--font', action='append')
    parser.add_argument('--anchor', choices=['t', 'ctr', 'b'], action='append')
    parser.add_argument('--uniform-paragraph', action='store_true')
    args = parser.parse_args()
    generate(args.output, args.font_size, args.font_align, args.font, args.anchor,
             args.uniform_paragraph)

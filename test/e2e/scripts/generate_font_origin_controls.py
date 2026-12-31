"""Generate observations that separate font origins, alignment and glyph advances.

Native PNG/PDF exports are required before drawing rasterization conclusions.
The source and case metadata are deterministic; existing output is preserved.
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


PIXEL_EMU = 9525
ROWS = [('HHHHHHHHHHHH', 0), ('AVAVAV AVAVAV', 1200), ('MLH ALPHA HLM', 1200)]


def generate(output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    if (output / 'source.pptx').exists() or (output / 'cases.json').exists():
        raise FileExistsError(f'Preserving existing source/metadata in {output}')
    deck = Presentation()
    deck.slide_width, deck.slide_height = Emu(1280 * PIXEL_EMU), Emu(720 * PIXEL_EMU)
    cases = []
    matrix = product(['Arial', 'Avenir Next LT Pro'], [20, 36], [False, True],
                     ['l', 'ctr', 'r'], [100000, 110000, 150000], [.13, .63])
    for index, (family, points, bold, alignment, spacing, phase) in enumerate(matrix):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x = round((30 + index % 2 * 620 + phase) * PIXEL_EMU)
        y = round((25 + index % 4 // 2 * 350 + phase) * PIXEL_EMU)
        width, height = 580, 310
        shape = slide.shapes.add_textbox(Emu(x), Emu(y), Emu(width * PIXEL_EMU), Emu(height * PIXEL_EMU))
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        shape.line.fill.background()
        shape._element.spPr.append(OxmlElement('a:effectLst'))
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = False
        frame.margin_left = frame.margin_right = Emu(10 * PIXEL_EMU)
        frame.margin_top = frame.margin_bottom = Emu(5 * PIXEL_EMU)
        frame._txBody.bodyPr.set('anchor', 't')
        frame._txBody.bodyPr.set('spcFirstLastPara', '1')
        frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
        for row_index, (text, kerning) in enumerate(ROWS):
            paragraph = frame.paragraphs[0] if row_index == 0 else frame.add_paragraph()
            paragraph.space_before = paragraph.space_after = Pt(0)
            properties = paragraph._p.get_or_add_pPr()
            properties.set('algn', alignment)
            line_spacing, percentage = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            percentage.set('val', str(spacing))
            line_spacing.append(percentage)
            properties.insert(0, line_spacing)
            properties.append(OxmlElement('a:buNone'))
            default = OxmlElement('a:defRPr')
            default.set('sz', str(points * 100))
            default.set('b', '1' if bold else '0')
            default.set('i', '0')
            default.set('kern', str(kerning))
            latin = OxmlElement('a:latin')
            latin.set('typeface', family)
            default.append(latin)
            properties.append(default)
            run = paragraph.add_run()
            run.text = text
            run._r.get_or_add_rPr().append(OxmlElement('a:effectLst'))
            run.font.name, run.font.size = family, Pt(points)
            run.font.bold, run.font.italic = bold, False
            run.font.color.rgb = RGBColor(220, 20, 40)
            run._r.get_or_add_rPr().set('kern', str(kerning))
        cases.append(dict(
            name=f'{family}-{points}-b{bold}-{alignment}-sp{spacing}-phase{round(phase * 100):02d}',
            slide=index // 4 + 1, family=family, points=points, bold=bold,
            alignment=alignment, spacing=spacing, phase=phase,
            positionPx=[x / PIXEL_EMU, y / PIXEL_EMU], sizePx=[width, height],
            rows=[dict(text=text, kerningThresholdHundredthsPt=kern) for text, kern in ROWS],
        ))
    deck.save(output / 'source.pptx')
    (output / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only', purpose='font origin/alignment/spacing interaction',
        nativeDpi=96, cases=cases,
    ), indent=2) + '\n', encoding='utf-8')
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

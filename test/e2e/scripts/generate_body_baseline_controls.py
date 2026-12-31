"""Generate native observations for body baselines, wrapping and autofit.

PowerPoint PNG/PDF exports are required; generated cases are not acceptance scores.
Existing source/metadata is preserved. No fonts or reference images are generated.
"""
from __future__ import annotations

import argparse
import json
import math
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Emu, Pt

PIXEL_EMU = 9525
FITS = {'none': None, 'normal': {}, 'scaled': {'fontScale': '92500'},
        'reduced': {'fontScale': '55000', 'lnSpcReduction': '20000'}}
WORD = 'HHHHHH'


def generate(options) -> None:
    folder = options.output
    if (folder / 'source.pptx').exists() or (folder / 'cases.json').exists():
        raise FileExistsError(f'Preserving existing source/metadata in {folder}')
    sizes = list(dict.fromkeys(options.points or [20, 24, 32, 55]))
    if any(not math.isfinite(v) or not 6 <= v <= 72 or abs(v * 100 - round(v * 100)) > 1e-6
           for v in sizes):
        raise ValueError('Font sizes must be finite hundredths of a point in [6, 72]')
    fits = list(dict.fromkeys(options.fit or FITS))
    spacings = list(dict.fromkeys(options.spacing or ['default', '100000', '107000']))
    patterns = list(dict.fromkeys(options.pattern or ['paragraphs', 'soft', 'wrapped']))
    deck, cases = Presentation(), []
    deck.slide_width, deck.slide_height = Emu(1280 * PIXEL_EMU), Emu(720 * PIXEL_EMU)
    for index, (points, bold, fit, spacing, pattern, edge) in enumerate(product(
        sizes, [False, True], fits, spacings, patterns, [False, True],
    )):
        if index % 2 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        scale = int((FITS[fit] or {}).get('fontScale', '100000')) / 100000
        predicted_points = math.floor(points * scale + .5) if scale < 1 else points
        # One word per physical line in wrapped controls, using the independently
        # observed whole-point autofit size only to choose authored frame width.
        width = min(580, predicted_points * 4 / 3 * 5.5 + 20)
        x, y, height = 30 + index % 2 * 620, 25, 660
        w = round(width * PIXEL_EMU)
        shape = slide.shapes.add_textbox(Emu(x * PIXEL_EMU), Emu(y * PIXEL_EMU),
                                        Emu(w), Emu(height * PIXEL_EMU))
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        shape.line.fill.background()
        shape._element.spPr.append(OxmlElement('a:effectLst'))
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = pattern == 'wrapped'
        frame.margin_left = frame.margin_right = Emu(10 * PIXEL_EMU)
        frame.margin_top = frame.margin_bottom = Emu(5 * PIXEL_EMU)
        body = frame._txBody.bodyPr
        body.set('anchor', 't')
        if edge:
            body.set('spcFirstLastPara', '1')
        fit_node = OxmlElement('a:noAutofit' if fit == 'none' else 'a:normAutofit')
        for key, value in (FITS[fit] or {}).items():
            fit_node.set(key, value)
        body.append(fit_node)
        texts = [WORD] * 4 if pattern == 'paragraphs' else [
            ('\n' if pattern == 'soft' else ' ').join([WORD] * 4)]
        for paragraph_index, text in enumerate(texts):
            paragraph = frame.paragraphs[0] if paragraph_index == 0 else frame.add_paragraph()
            paragraph.space_before = paragraph.space_after = Pt(0)
            properties = paragraph._p.get_or_add_pPr()
            properties.set('algn', 'l')
            if spacing != 'default':
                line, percent = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
                percent.set('val', spacing)
                line.append(percent)
                properties.insert(0, line)
            properties.append(OxmlElement('a:buNone'))
            defaults = OxmlElement('a:defRPr')
            for key, value in {'sz': str(round(points * 100)), 'b': '1' if bold else '0',
                               'i': '0', 'kern': '0'}.items():
                defaults.set(key, value)
            latin = OxmlElement('a:latin')
            latin.set('typeface', 'Arial')
            defaults.append(latin)
            properties.append(defaults)
            for run_index, part in enumerate(text.split('\n')):
                if run_index:
                    paragraph._p.append(OxmlElement('a:br'))
                run = paragraph.add_run()
                run.text = part
                run._r.get_or_add_rPr().append(OxmlElement('a:effectLst'))
                run.font.name, run.font.size = 'Arial', Pt(points)
                run.font.bold, run.font.italic = bold, False
                run.font.color.rgb = RGBColor(220, 20, 40)
                run._r.get_or_add_rPr().set('kern', '0')
        cases.append(dict(
            name=f'Arial-{points:g}-b{int(bold)}-{fit}-sp{spacing}-{pattern}-edge{int(edge)}',
            slide=index // 2 + 1, family='Arial', points=points, bold=bold, fit=fit,
            fontScale=scale, lineSpacingReduction=int((FITS[fit] or {}).get('lnSpcReduction', '0')),
            spacing=spacing, pattern=pattern, spcFirstLastPara=True if edge else None,
            positionPx=[x, y], sizePx=[w / PIXEL_EMU, height],
            word=WORD, expectedPhysicalLines=4, paragraphCount=len(texts),
            predictedAutofitPoints=predicted_points,
        ))
    folder.mkdir(parents=True, exist_ok=True)
    deck.save(folder / 'source.pptx')
    (folder / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only', nativeDpi=96,
        purpose='body baseline: default/explicit spacing, fitting, physical line and edge interactions',
        cases=cases,
    ), indent=2) + '\n', encoding='utf-8')
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--points', action='append', type=float)
    parser.add_argument('--fit', action='append', choices=list(FITS))
    parser.add_argument('--spacing', action='append', choices=['default', '100000', '107000'])
    parser.add_argument('--pattern', action='append', choices=['paragraphs', 'soft', 'wrapped'])
    generate(parser.parse_args())

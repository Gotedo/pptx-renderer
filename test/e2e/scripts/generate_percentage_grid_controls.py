"""Native percentage-line controls: zero spacing, uniform sizes and blank cells."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists()
deck = Presentation()
deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (family, points, percent, mode) in enumerate(product(
    ['Arial', 'Avenir Next LT Pro Light', 'Lucida Calligraphy'],
    [18, 30], [110000, 150000], ['plain', 'tabs', 'mixed', 'empty'],
)):
    if i % 4 == 0:
        slide = deck.slides.add_slide(deck.slide_layouts[6])
    x, y = 30.13 + i % 2 * 620, 25.17 + i % 4 // 2 * 350
    shape = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96),
                                    Inches(580 / 96), Inches(280 / 96))
    shape.fill.solid()
    shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
    frame = shape.text_frame
    frame.auto_size = None
    frame.word_wrap = True
    frame.margin_left = frame.margin_right = Inches(9.6 / 96)
    frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
    frame._txBody.bodyPr.set('anchor', 't')
    frame._txBody.bodyPr.set('spcFirstLastPara', '1')
    frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
    samples = ['AgQp ONE', 'AgQp TWO', 'AgQp THREE']
    if mode == 'tabs': samples = ['AgQp\tONE', 'AgQp\tTWO', 'AgQp\tTHREE']
    if mode == 'empty': samples = ['AgQp ONE', '', 'AgQp TWO', '', 'AgQp THREE']
    for j, text in enumerate(samples):
        p = frame.paragraphs[0] if j == 0 else frame.add_paragraph()
        size = points if text else (10.5 if j == 1 else 20)
        p.space_before = p.space_after = Pt(0)
        props = p._p.get_or_add_pPr()
        props.set('fontAlgn', 'base')
        spacing = props.get_or_add_lnSpc()
        pct = OxmlElement('a:spcPct')
        pct.set('val', str(percent))
        spacing.append(pct)
        props.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', str(round(size * 100)))
        default.set('b', '0')
        default.set('i', '0')
        latin = OxmlElement('a:latin')
        latin.set('typeface', family)
        default.append(latin)
        props.append(default)
        if not text:
            end = OxmlElement('a:endParaRPr')
            end.set('sz', str(round(size * 100)))
            end.append(OxmlElement('a:latin'))
            end[0].set('typeface', family)
            p._p.append(end)
        for k, part in enumerate(([text[:5], text[5:]] if mode == 'mixed' else [text]) if text else []):
            run = p.add_run()
            run.text = part
            run.font.name, run.font.size = family, Pt(size)
            run.font.bold = mode == 'mixed' and family == 'Arial' and k == 1
            run.font.italic = mode == 'mixed' and k == 0
            run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{family}-{points}-{percent}-{mode}', slide=i // 4 + 1,
                      family=family, points=points, percentage=percent, mode=mode,
                      positionPx=[x, y], sizePx=[580, 280]))
deck.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))
print(f'{len(cases)} cases, {len(deck.slides)} slides')

"""Native default-line baselines for ordinary shapes and title placeholders."""
import argparse
import json
from itertools import product
from pathlib import Path
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('output', type=Path)
parser.add_argument('--compact', action='store_true', help='Use frames close to the nominal line height')
options = parser.parse_args()
out = options.output
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists()
deck = Presentation()
deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (family, points, anchor, bold, kind) in enumerate(product(
    ['Arial', 'Avenir Next LT Pro', 'Trebuchet MS', 'Segoe UI'],
    [18, 36], ['t', 'ctr', 'b'], [False, True], ['ordinary', 'title'],
)):
    if i % 4 == 0:
        slide = deck.slides.add_slide(deck.slide_layouts[6])
    height = (40 if points == 18 else 64) if options.compact else 280
    x, y = 30.13 + i % 2 * 620, 25.17 + i % 4 // 2 * 350
    shape = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96), Inches(580 / 96), Inches(height / 96))
    if kind == 'title':
        placeholder = OxmlElement('p:ph')
        placeholder.set('type', 'title')
        shape._element.nvSpPr.nvPr.append(placeholder)
    shape.fill.solid()
    shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
    frame = shape.text_frame
    frame.auto_size = None
    frame.word_wrap = False
    frame.margin_left = frame.margin_right = Inches(9.6 / 96)
    frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
    frame._txBody.bodyPr.set('anchor', anchor)
    frame._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
    paragraph = frame.paragraphs[0]
    paragraph.space_before = paragraph.space_after = Pt(0)
    props = paragraph._p.get_or_add_pPr()
    props.set('algn', 'l')
    props.append(OxmlElement('a:buNone'))
    default = OxmlElement('a:defRPr')
    default.set('sz', str(points * 100))
    default.set('b', '1' if bold else '0')
    latin = OxmlElement('a:latin')
    latin.set('typeface', family)
    default.append(latin)
    props.append(default)
    run = paragraph.add_run()
    run.text = 'HIgp'
    run.font.name, run.font.size = family, Pt(points)
    run.font.bold, run.font.italic = bold, False
    run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{family}-{points}-{anchor}-b{bold}-{kind}', slide=i // 4 + 1,
                      family=family, points=points, anchor=anchor, bold=bold, kind=kind,
                      positionPx=[x, y], sizePx=[580, height]))
deck.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))
print(f'{len(cases)} controls on {len(deck.slides)} slides')

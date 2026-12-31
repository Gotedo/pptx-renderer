"""Native bullet controls for mixed weight/style, wrapping and percentage cells."""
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
parser.add_argument('--double-triple', action='store_true', help='Generate mixed-style double/triple spacing controls')
options = parser.parse_args()
out = options.output
height = 340 if options.double_triple else 280
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists()
deck = Presentation()
deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (family, percent, mode, fit) in enumerate(product(
    ['Arial', 'Avenir Next LT Pro', 'Segoe UI', 'Trebuchet MS'],
    [200000, 300000] if options.double_triple else [110000, 150000],
    ['mixed', 'mixed-italic'] if options.double_triple else ['regular', 'bold', 'mixed', 'mixed-italic'],
    ['noAutofit', 'spAutoFit'],
)):
    if i % 4 == 0:
        slide = deck.slides.add_slide(deck.slide_layouts[6])
    x, y = 30.13 + i % 2 * 620, 25.17 + i % 4 // 2 * 350
    shape = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96), Inches(580 / 96), Inches(height / 96))
    shape.fill.solid()
    shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
    frame = shape.text_frame
    frame.auto_size = None
    frame.word_wrap = True
    frame.margin_left = frame.margin_right = Inches(9.6 / 96)
    frame.margin_top = frame.margin_bottom = Inches(4.8 / 96)
    frame._txBody.bodyPr.set('anchor', 't')
    frame._txBody.bodyPr.append(OxmlElement('a:' + fit))
    samples = [('AgQp alpha ', 'and beta describe ordinary cells with several words'), ('Final ', 'AgQp')]
    for j, parts in enumerate(samples):
        para = frame.paragraphs[0] if j == 0 else frame.add_paragraph()
        para.space_before = Pt(6)
        para.space_after = Pt(0)
        props = para._p.get_or_add_pPr()
        props.set('marL', str(30 * 9525))
        props.set('indent', str(-30 * 9525))
        props.set('algn', 'l')
        spacing = props.get_or_add_lnSpc()
        pct = OxmlElement('a:spcPct')
        pct.set('val', str(percent))
        spacing.append(pct)
        bullet_font, bullet = OxmlElement('a:buFont'), OxmlElement('a:buChar')
        bullet_font.set('typeface', 'Arial')
        bullet.set('char', '•')
        props.append(bullet_font)
        props.append(bullet)
        default = OxmlElement('a:defRPr')
        default.set('sz', '2000')
        latin = OxmlElement('a:latin')
        latin.set('typeface', family)
        default.append(latin)
        props.append(default)
        for k, text in enumerate(parts):
            run = para.add_run()
            run.text = text
            run.font.name, run.font.size = family, Pt(20)
            run.font.bold = mode == 'bold' or mode == 'mixed' and k == 0
            run.font.italic = mode == 'mixed-italic' and k == 0
            run.font.underline = k == 0
            run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{family}-{percent}-{mode}-{fit}', slide=i // 4 + 1,
                      family=family, points=20, percentage=percent, mode=mode, fit=fit,
                      positionPx=[x, y], sizePx=[580, height]))
deck.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))
print(f'{len(cases)} controls on {len(deck.slides)} slides')

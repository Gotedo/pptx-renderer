"""Native PNG controls for character advances, independent of PDF text positions."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/font-advance-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite native controls'
deck = Presentation()
deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
fonts = ['Arial', 'Avenir Next LT Pro Light', 'Segoe UI', 'Trebuchet MS', 'Aptos']
for index, (family, size, bold, scale) in enumerate(product(fonts, [20, 32], [False, True], [100000, 92500])):
    if index % 4 == 0:
        slide = deck.slides.add_slide(deck.slide_layouts[6])
    x, y = 30 + index % 2 * 620, 30 + (index % 4 // 2) * 340
    shape = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96), Inches(580 / 96), Inches(330 / 96))
    shape.fill.solid()
    shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
    text = shape.text_frame
    text.auto_size = None
    text.word_wrap = False
    text.margin_left = text.margin_right = Inches(10 / 96)
    text.margin_top = text.margin_bottom = Inches(5 / 96)
    body = text._txBody.bodyPr
    body.set('spcFirstLastPara', '1')
    fit = OxmlElement('a:noAutofit' if scale == 100000 else 'a:normAutofit')
    if scale < 100000:
        fit.set('fontScale', str(scale))
    body.append(fit)
    for row, char in enumerate('Hmir'):
        paragraph = text.paragraphs[0] if row == 0 else text.add_paragraph()
        paragraph.space_before = paragraph.space_after = Pt(0)
        properties = paragraph._p.get_or_add_pPr()
        spacing, percentage = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
        percentage.set('val', '100000')
        spacing.append(percentage)
        properties.insert(0, spacing)
        properties.append(OxmlElement('a:buNone'))
        defaults = OxmlElement('a:defRPr')
        defaults.set('sz', str(size * 100))
        defaults.set('b', '1' if bold else '0')
        latin = OxmlElement('a:latin')
        latin.set('typeface', family)
        defaults.append(latin)
        properties.append(defaults)
        run = paragraph.add_run()
        run.text = char * 12
        run.font.name, run.font.size, run.font.bold = family, Pt(size), bold
        run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{family}-{size}-bold{bold}-scale{scale}', slide=index // 4 + 1,
                      positionPx=[x, y], sizePx=[580, 330], font=family, size=size,
                      bold=bold, scale=scale, rows=list('Hmir'), repeats=12))
deck.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))
print(f'{len(cases)} cases on {len(deck.slides)} slides')

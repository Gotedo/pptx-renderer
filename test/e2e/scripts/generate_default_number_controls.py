"""Generate observation-only default numbered-paragraph line-cell controls."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/default-number-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, size, space, fit) in enumerate(product(['Arial', 'Avenir Next LT Pro Light'], [19, 28], [3, 6], ['spAutoFit', 'noAutofit'])):
    if i % 4 == 0:
        slide = p.slides.add_slide(p.slide_layouts[6])
    x, y = 30 + i % 2 * 620, 30 + i % 4 // 2 * 340
    sh = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96), Inches(580 / 96), Inches(280 / 96))
    sh.fill.solid()
    sh.fill.fore_color.rgb = RGBColor(245, 245, 245)
    tf = sh.text_frame
    tf.auto_size = None
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = Inches(10 / 96)
    tf.margin_top = tf.margin_bottom = Inches(5 / 96)
    tf._txBody.bodyPr.append(OxmlElement('a:' + fit))
    for j in range(4):
        para = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        para.space_before = para.space_after = Pt(space)
        pr = para._p.get_or_add_pPr()
        pr.set('marL', str(96 * 9525))
        pr.set('indent', str(-96 * 9525))
        pr.set('lvl', '1')
        bf = OxmlElement('a:buFont')
        bf.set('typeface', font)
        pr.append(bf)
        num = OxmlElement('a:buAutoNum')
        num.set('type', 'arabicParenR')
        pr.append(num)
        default = OxmlElement('a:defRPr')
        default.set('sz', str(size * 100))
        latin = OxmlElement('a:latin')
        latin.set('typeface', font)
        default.append(latin)
        pr.append(default)
        run = para.add_run()
        run.text = f'AgQp item {chr(65 + j)}'
        run.font.name, run.font.size = font, Pt(size)
        run.font.bold = True
        run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{font}-{size}-space{space}-{fit}', slide=i // 4 + 1,
                      positionPx=[x, y], sizePx=[580, 280], font=font, size=size,
                      space=space, fit=fit))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

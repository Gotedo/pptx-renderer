"""Generate observation-only default-tab controls for native PowerPoint export."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/default-tab-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, interval, count, split) in enumerate(product(['Arial', 'Trebuchet MS'], [44, 64], [1, 2], [False, True])):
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
    tf._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
    para = tf.paragraphs[0]
    para.space_before = para.space_after = Pt(0)
    pr = para._p.get_or_add_pPr()
    for key, value in {'marL': '0', 'indent': '0', 'algn': 'l', 'defTabSz': str(interval * 9525)}.items():
        pr.set(key, value)
    pr.append(OxmlElement('a:buNone'))
    parts = ['AB', '\t' * count, 'X'] if split else ['AB' + '\t' * count + 'X']
    for part in parts:
        run = para.add_run()
        run.text = part
        run.font.name, run.font.size = font, Pt(24)
        run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{font}-{interval}-{count}-{split}', slide=i // 4 + 1, positionPx=[x, y], font=font, interval=interval, count=count, split=split))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

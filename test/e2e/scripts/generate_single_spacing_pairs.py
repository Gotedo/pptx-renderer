"""Compare authored 100% and default spacing on otherwise identical native text."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/single-spacing-pairs')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, size, count, edges, explicit) in enumerate(product(['Arial', 'Avenir Next LT Pro Light', 'Segoe UI', 'Trebuchet MS'], [20, 32], [1, 3], [False, True], [False, True])):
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
    tf._txBody.bodyPr.set('spcFirstLastPara', '1' if edges else '0')
    tf._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
    for j in range(count):
        para = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        para.space_before = para.space_after = Pt(3)
        pr = para._p.get_or_add_pPr()
        if explicit:
            ln, pct = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            pct.set('val', '100000')
            ln.append(pct)
            pr.insert(0, ln)
        pr.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', str(size * 100))
        latin = OxmlElement('a:latin')
        latin.set('typeface', font)
        default.append(latin)
        pr.append(default)
        for k, text in enumerate(['AgQp ', f'line {j + 1}']):
            run = para.add_run()
            run.text = text
            run.font.name, run.font.size = font, Pt(size)
            run.font.bold = j == 0 and k == 0
            run.font.color.rgb = RGBColor(220, 20, 40)
        if j == 1:
            para.add_line_break()
            run = para.add_run()
            run.text = 'Soft AgQp'
            run.font.name, run.font.size = font, Pt(size)
            run.font.bold = False
            run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{font}-{size}-paragraphs{count}-edges{edges}-explicit{explicit}', slide=i // 4 + 1, positionPx=[x, y], sizePx=[580, 280], font=font, size=size, count=count, edges=edges, explicit=explicit))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

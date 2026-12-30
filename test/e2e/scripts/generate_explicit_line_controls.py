"""Generate observation-only explicit percentage line-spacing controls."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/explicit-line-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, spacing, mixed, edges) in enumerate(product(['Arial', 'Avenir Next LT Pro'], [110000, 150000], [False, True], [False, True])):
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
    bp = tf._txBody.bodyPr
    bp.set('spcFirstLastPara', '1' if edges else '0')
    bp.append(OxmlElement('a:noAutofit'))
    for j in range(2):
        para = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        para.space_before = para.space_after = Pt(0)
        pr = para._p.get_or_add_pPr()
        pr.set('marL', '0')
        pr.set('indent', '0')
        ln = OxmlElement('a:lnSpc')
        pct = OxmlElement('a:spcPct')
        pct.set('val', str(spacing))
        ln.append(pct)
        pr.insert(0, ln)
        pr.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', '2000')
        latin = OxmlElement('a:latin')
        latin.set('typeface', font)
        default.append(latin)
        pr.append(default)
        for k, text in enumerate(['AgQp ', 'first line'] if j == 0 else ['Final AgQp']):
            run = para.add_run()
            run.text = text
            run.font.name, run.font.size = font, Pt(20)
            run.font.bold = not mixed or k == 1
            run.font.italic = mixed and j == 1
            run.font.color.rgb = RGBColor(220, 20, 40)
        if j == 0:
            para.add_line_break()
            run = para.add_run()
            run.text = 'AgQp second line'
            run.font.name, run.font.size = font, Pt(20)
            run.font.bold, run.font.italic = not mixed, mixed
            run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{font}-{spacing}-mixed{mixed}-edges{edges}', slide=i // 4 + 1,
                      positionPx=[x, y], sizePx=[580, 280], font=font, spacing=spacing,
                      mixed=mixed, edges=edges))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

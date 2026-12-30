"""Generate native controls for real and synthesized bold Latin font faces."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/synthetic-bold-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, size, bold) in enumerate(product(['Arial', 'Avenir Next LT Pro Light', 'Lucida Calligraphy', 'Cambria Math'], [20, 36], [False, True])):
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
    tf._txBody.bodyPr.set('spcFirstLastPara', '1')
    tf._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
    para = tf.paragraphs[0]
    para.space_before = para.space_after = Pt(0)
    pr = para._p.get_or_add_pPr()
    ln, pct = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
    pct.set('val', '110000')
    ln.append(pct)
    pr.insert(0, ln)
    pr.append(OxmlElement('a:buNone'))
    default = OxmlElement('a:defRPr')
    default.set('sz', str(size * 100))
    latin = OxmlElement('a:latin')
    latin.set('typeface', font)
    default.append(latin)
    pr.append(default)
    run = para.add_run()
    run.text = 'AgQp weight sample'
    run.font.name, run.font.size = font, Pt(size)
    run.font.bold = bold
    run.font.italic = font == 'Lucida Calligraphy'
    run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{font}-{size}-bold{bold}', slide=i // 4 + 1, positionPx=[x, y], sizePx=[580, 280], font=font, size=size, bold=bold))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

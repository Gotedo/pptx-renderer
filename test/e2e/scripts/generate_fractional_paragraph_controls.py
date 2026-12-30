"""Generate native controls for fractional point paragraph spacing."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/fractional-paragraph-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (size, space, edge, explicit) in enumerate(product([18, 20], [6.25, 6.5, 6.75, 7.25, 7.5, 7.75], ['before', 'after'], [False, True])):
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
    for j in range(3):
        para = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        para.space_before = Pt(space if edge == 'before' else 0)
        para.space_after = Pt(space if edge == 'after' else 0)
        pr = para._p.get_or_add_pPr()
        if explicit:
            ln, pct = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            pct.set('val', '110000')
            ln.append(pct)
            pr.insert(0, ln)
        pr.append(OxmlElement('a:buNone'))
        default = OxmlElement('a:defRPr')
        default.set('sz', str(size * 100))
        latin = OxmlElement('a:latin')
        latin.set('typeface', 'Arial')
        default.append(latin)
        pr.append(default)
        run = para.add_run()
        run.text = f'AgQp paragraph {j + 1}'
        run.font.name, run.font.size = 'Arial', Pt(size)
        run.font.bold = False
        run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'Arial-{size}-{edge}{space}-explicit{explicit}', slide=i // 4 + 1, positionPx=[x, y], sizePx=[580, 280], size=size, space=space, edge=edge, explicit=explicit))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

"""Generate observation-only mixed-size percentage line-spacing controls."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/mixed-size-line-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, size, larger_first, fit, spacing) in enumerate(product(['Arial', 'Avenir Next LT Pro'], [20, 32], [True, False], ['noAutofit', 'normAutofit'], [110000, 150000])):
    if i % 4 == 0:
        slide = p.slides.add_slide(p.slide_layouts[6])
    x, y = 30 + i % 2 * 620, 30 + i % 4 // 2 * 340
    # The largest four-line case needs its full line cells plus both insets.
    # Keep its visible text clear of the next sample on the same slide.
    height = 330 if size == 32 else 280
    sh = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96), Inches(580 / 96), Inches(height / 96))
    sh.fill.solid()
    sh.fill.fore_color.rgb = RGBColor(245, 245, 245)
    tf = sh.text_frame
    tf.auto_size = None
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = Inches(10 / 96)
    tf.margin_top = tf.margin_bottom = Inches(5 / 96)
    tf._txBody.bodyPr.set('spcFirstLastPara', '1')
    fit_node = OxmlElement('a:' + fit)
    if fit == 'normAutofit':
        fit_node.set('fontScale', '100000')
    tf._txBody.bodyPr.append(fit_node)
    para = tf.paragraphs[0]
    para.space_before = para.space_after = Pt(0)
    pr = para._p.get_or_add_pPr()
    ln, pct = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
    pct.set('val', str(spacing))
    ln.append(pct)
    pr.insert(0, ln)
    pr.append(OxmlElement('a:buNone'))
    default = OxmlElement('a:defRPr')
    default.set('sz', str(size * 100))
    latin = OxmlElement('a:latin')
    latin.set('typeface', font)
    default.append(latin)
    pr.append(default)
    for j in range(3):
        heading = j == (0 if larger_first else 2)
        if heading:
            run = para.add_run()
            run.text = 'AgQp label '
            run.font.name, run.font.size = font, Pt(size + 4)
            run.font.bold = True
            run.font.color.rgb = RGBColor(220, 20, 40)
        run = para.add_run()
        run.text = 'AgQp body' if j != 1 else 'AgQp body with words to wrap into another line'
        run.font.name, run.font.size = font, Pt(size)
        run.font.bold = False
        run.font.color.rgb = RGBColor(220, 20, 40)
        if j < 2:
            para.add_line_break()
            br = para._p[-1]
            rp = OxmlElement('a:rPr')
            rp.set('sz', str(size * 100))
            latin = OxmlElement('a:latin')
            latin.set('typeface', font)
            rp.append(latin)
            br.append(rp)
    cases.append(dict(name=f'{font}-{size}-largerFirst{larger_first}-{fit}-{spacing}', slide=i // 4 + 1, positionPx=[x, y], sizePx=[580, height], font=font, size=size, largerFirst=larger_first, fit=fit, spacing=spacing))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

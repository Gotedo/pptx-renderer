"""Native blank paragraph height, including endParaRPr size and line reduction."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/empty-paragraph-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, size, blank, spacing, reduction) in enumerate(product(['Arial', 'Avenir Next LT Pro Light', 'Segoe UI', 'Trebuchet MS'], [20, 32], ['same', 'smaller'], [None, 100000, 110000], [0, 10000])):
    if i % 4 == 0:
        slide = p.slides.add_slide(p.slide_layouts[6])
    x, y = 30 + i % 2 * 620, 30 + i % 4 // 2 * 340
    sh = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96), Inches(580 / 96), Inches(330 / 96))
    sh.fill.solid()
    sh.fill.fore_color.rgb = RGBColor(245, 245, 245)
    tf = sh.text_frame
    tf.auto_size = None
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = Inches(10 / 96)
    tf.margin_top = tf.margin_bottom = Inches(5 / 96)
    tf._txBody.bodyPr.set('spcFirstLastPara', '1')
    mode = OxmlElement('a:normAutofit')
    mode.set('fontScale', '100000')
    mode.set('lnSpcReduction', str(reduction))
    tf._txBody.bodyPr.append(mode)
    def props(tag, points):
        pr = OxmlElement(tag)
        pr.set('sz', str(points * 100))
        pr.set('b', '0')
        latin = OxmlElement('a:latin')
        latin.set('typeface', font)
        pr.append(latin)
        return pr
    for j in range(5):
        para = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        para.space_before = para.space_after = Pt(0)
        pr = para._p.get_or_add_pPr()
        if spacing is not None:
            ln, pct = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            pct.set('val', str(spacing))
            ln.append(pct)
            pr.insert(0, ln)
        pr.append(OxmlElement('a:buNone'))
        pr.append(props('a:defRPr', size))
        if j % 2:
            para._p.append(props('a:endParaRPr', size if blank == 'same' else 12))
        else:
            run = para.add_run()
            run.text = 'AgQp line'
            run.font.name, run.font.size = font, Pt(size)
            run.font.bold = False
            run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{font}-{size}-{blank}-spacing{spacing}-reduction{reduction}', slide=i // 4 + 1, positionPx=[x, y], sizePx=[580, 330], font=font, size=size, blank=blank, spacing=spacing, reduction=reduction))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

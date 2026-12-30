"""Native explicit percentage cells with a retained terminal soft-break line."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/trailing-break-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, size, spacing, fit, end) in enumerate(product(['Arial', 'Avenir Next LT Pro Light'], [20, 32], [107000, 110000, 150000], ['noAutofit', 'normAutofit'], ['matching', 'inherited', 'smaller'])):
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
    mode = OxmlElement('a:' + fit)
    if fit == 'normAutofit':
        mode.set('fontScale', '100000')
    tf._txBody.bodyPr.append(mode)
    def props(tag, points):
        pr = OxmlElement(tag)
        pr.set('sz', str(points * 100))
        pr.set('b', '0')
        latin = OxmlElement('a:latin')
        latin.set('typeface', font)
        pr.append(latin)
        return pr
    for j in range(2):
        para = tf.paragraphs[0] if j == 0 else tf.add_paragraph()
        para.space_before = para.space_after = Pt(0)
        pr = para._p.get_or_add_pPr()
        ln, pct = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
        pct.set('val', str(spacing))
        ln.append(pct)
        pr.insert(0, ln)
        pr.append(OxmlElement('a:buNone'))
        pr.append(props('a:defRPr', size))
        for k in range(2 if j == 0 else 1):
            if k:
                para.add_line_break()
            run = para.add_run()
            run.text = 'AgQp line'
            run.font.name, run.font.size = font, Pt(size)
            run.font.bold = False
            run.font.color.rgb = RGBColor(220, 20, 40)
        if j == 0:
            para.add_line_break()
            if end != 'inherited':
                para._p[-1].append(props('a:rPr', size if end == 'matching' else 12))
                para._p.append(props('a:endParaRPr', size if end == 'matching' else 12))
    cases.append(dict(name=f'{font}-{size}-{spacing}-{fit}-{end}', slide=i // 4 + 1, positionPx=[x, y], sizePx=[580, 330], font=font, size=size, spacing=spacing, fit=fit, end=end))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

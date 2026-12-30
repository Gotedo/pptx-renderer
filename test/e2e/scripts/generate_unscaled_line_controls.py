"""Generate observation-only unscaled font-size and fitting line-spacing controls."""
import json
import sys
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('docs/agent-tmp/teach-music/unscaled-line-control')
out.mkdir(parents=True, exist_ok=True)
assert not (out / 'source.pptx').exists(), 'Refuse to overwrite a control'
p = Presentation()
p.slide_width, p.slide_height = Inches(1280 / 96), Inches(720 / 96)
cases = []
for i, (font, size, fit, spacing, highlight) in enumerate(product(['Arial', 'Avenir Next LT Pro Light'], [20, 32], ['noAutofit', 'normAutofit'], [100000, 110000], [False, True])):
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
    bp.set('spcFirstLastPara', '1')
    bp.append(OxmlElement('a:' + fit))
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
        default.set('sz', str(size * 100))
        latin = OxmlElement('a:latin')
        latin.set('typeface', font)
        default.append(latin)
        pr.append(default)
        for k, text in enumerate(['AgQp ', 'first line'] if j == 0 else ['Final AgQp']):
            run = para.add_run()
            run.text = text
            run.font.name, run.font.size = font, Pt(size)
            run.font.bold = False
            run.font.italic = False
            run.font.color.rgb = RGBColor(220, 20, 40)
            if highlight:
                h = OxmlElement('a:highlight')
                c = OxmlElement('a:srgbClr')
                c.set('val', '00FFFF')
                h.append(c)
                rpr = run._r.get_or_add_rPr()
                latin = rpr.find('{http://schemas.openxmlformats.org/drawingml/2006/main}latin')
                rpr.insert(list(rpr).index(latin), h)
        if j == 0:
            para.add_line_break()
            run = para.add_run()
            run.text = 'AgQp second line'
            run.font.name, run.font.size = font, Pt(size)
            run.font.bold, run.font.italic = False, False
            run.font.color.rgb = RGBColor(220, 20, 40)
    cases.append(dict(name=f'{font}-{size}-{fit}-{spacing}-highlight{highlight}', slide=i // 4 + 1,
                      positionPx=[x, y], sizePx=[580, 280], font=font, spacing=spacing,
                      size=size, fit=fit, highlight=highlight))
p.save(out / 'source.pptx')
(out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))

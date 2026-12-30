"""Measure native line advances over twelve identical lines, with no paragraph gaps."""
import json
import sys
from itertools import product
from pathlib import Path
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out=Path(sys.argv[1]) if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/long-line-control')
out.mkdir(parents=True,exist_ok=True)
assert not(out/'source.pptx').exists(),'Refuse to overwrite a native control'
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96);cases=[]
for i,(font,size,spacing,reduction,kind) in enumerate(product(['Arial','Avenir Next LT Pro Light','Segoe UI','Trebuchet MS'],[20,32],[None,100000,110000],[0,10000],['soft','paragraph'])):
    if i%2==0:slide=p.slides.add_slide(p.slide_layouts[6])
    x,y=20+i%2*620,20
    sh=slide.shapes.add_textbox(Inches(x/96),Inches(y/96),Inches(600/96),Inches(690/96))
    sh.fill.solid();sh.fill.fore_color.rgb=RGBColor(245,245,245)
    tf=sh.text_frame;tf.auto_size=None;tf.word_wrap=False
    tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96)
    tf._txBody.bodyPr.set('spcFirstLastPara','1')
    fit=OxmlElement('a:normAutofit');fit.set('fontScale','100000');fit.set('lnSpcReduction',str(reduction));tf._txBody.bodyPr.append(fit)
    def style(para):
        para.space_before=para.space_after=Pt(0);pr=para._p.get_or_add_pPr()
        if spacing is not None:
            ln,pct=OxmlElement('a:lnSpc'),OxmlElement('a:spcPct');pct.set('val',str(spacing));ln.append(pct);pr.insert(0,ln)
        pr.append(OxmlElement('a:buNone'))
        default=OxmlElement('a:defRPr');default.set('sz',str(size*100));default.set('b','0');latin=OxmlElement('a:latin');latin.set('typeface',font);default.append(latin);pr.append(default)
    para=tf.paragraphs[0];style(para)
    for j in range(12):
        if j:
            if kind=='paragraph':para=tf.add_paragraph();style(para)
            else:para.add_line_break()
        run=para.add_run();run.text='AgQp line';run.font.name=font;run.font.size=Pt(size);run.font.bold=False;run.font.color.rgb=RGBColor(220,20,40)
    cases.append(dict(name=f'{font}-{size}-spacing{spacing}-reduction{reduction}-{kind}',slide=i//2+1,positionPx=[x,y],sizePx=[600,690],font=font,size=size,spacing=spacing,reduction=reduction,kind=kind,lines=12))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(planningMode='observation-only',cases=cases),indent=2))

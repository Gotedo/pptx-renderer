"""Native 100% line cells in wrapped versus one-line, single-paragraph text."""
import json
import sys
from itertools import product
from pathlib import Path
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches,Pt

out=Path(sys.argv[1])if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/wrapped-single-spacing-control')
out.mkdir(parents=True,exist_ok=True);assert not(out/'source.pptx').exists(),'Refuse to overwrite a control'
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96);cases=[]
for i,(font,size,fit,wrap,explicit)in enumerate(product(['Arial','Avenir Next LT Pro Light','Segoe UI','Trebuchet MS'],[20,32],['noAutofit','spAutoFit','normAutofit'],[True,False],[False,True])):
    if i%4==0:slide=p.slides.add_slide(p.slide_layouts[6])
    x,y=30+i%2*620,30+i%4//2*340
    sh=slide.shapes.add_textbox(Inches(x/96),Inches(y/96),Inches((180 if wrap else 580)/96),Inches(330/96));sh.fill.background()
    tf=sh.text_frame;tf.auto_size=None;tf.word_wrap=wrap
    tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96)
    tf._txBody.bodyPr.set('spcFirstLastPara','1');mode=OxmlElement('a:'+fit)
    if fit=='normAutofit':mode.set('fontScale','100000')
    tf._txBody.bodyPr.append(mode)
    para=tf.paragraphs[0];para.space_before=para.space_after=Pt(0);pr=para._p.get_or_add_pPr()
    if explicit:
        ln,pct=OxmlElement('a:lnSpc'),OxmlElement('a:spcPct');pct.set('val','100000');ln.append(pct);pr.insert(0,ln)
    pr.append(OxmlElement('a:buNone'));default=OxmlElement('a:defRPr');default.set('sz',str(size*100));latin=OxmlElement('a:latin');latin.set('typeface',font);default.append(latin);pr.append(default)
    for j,text in enumerate(['AgQp ','line AgQp line']):
        r=para.add_run();r.text=text;r.font.name=font;r.font.size=Pt(size);r.font.bold=j==0;r.font.color.rgb=RGBColor(220,20,40)
    cases.append(dict(name=f'{font}-{size}-{fit}-wrap{wrap}-explicit{explicit}',slide=i//4+1,positionPx=[x,y],sizePx=[580,330],font=font,size=size,fit=fit,wrap=wrap,explicit=explicit))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(planningMode='observation-only',cases=cases),indent=2))

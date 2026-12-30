"""Native highlight paint with unscaled and shrinking percentage line cells."""
import json,sys
from itertools import product
from pathlib import Path
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.oxml.ns import qn
from pptx.util import Inches,Pt
out=Path(sys.argv[1])if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/highlight-line-control');out.mkdir(parents=True,exist_ok=True);assert not(out/'source.pptx').exists()
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96);cases=[]
for i,(font,size,scale,color)in enumerate(product(['Arial','Avenir Next LT Pro Light','Segoe UI','Trebuchet MS'],[20,32],[100000,55000,92500],['FFFF00','FFFFFF'])):
 if i%4==0:slide=p.slides.add_slide(p.slide_layouts[6])
 x,y=30+i%2*620,30+i%4//2*340;sh=slide.shapes.add_textbox(Inches(x/96),Inches(y/96),Inches(580/96),Inches(330/96));sh.fill.solid();sh.fill.fore_color.rgb=RGBColor(245,245,245)
 tf=sh.text_frame;tf.auto_size=None;tf.word_wrap=False;tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96)
 body=tf._txBody.bodyPr;body.set('spcFirstLastPara','1');fit=OxmlElement('a:normAutofit');fit.set('fontScale',str(scale));reduction=20000 if scale<100000 else 0;fit.set('lnSpcReduction',str(reduction));body.append(fit)
 para=tf.paragraphs[0];para.space_before=para.space_after=Pt(0);pr=para._p.get_or_add_pPr();ln,pct=OxmlElement('a:lnSpc'),OxmlElement('a:spcPct');pct.set('val','110000');ln.append(pct);pr.insert(0,ln);pr.append(OxmlElement('a:buNone'));default=OxmlElement('a:defRPr');default.set('sz',str(size*100));default.set('b','1');latin=OxmlElement('a:latin');latin.set('typeface',font);default.append(latin);pr.append(default)
 for j in range(4):
  if j:para.add_line_break()
  for text,bold,italic,highlight in [('AgQp ',True,False,False),('paint ',False,False,True),('line',False,True,True)]:
   r=para.add_run();r.text=text;r.font.name=font;r.font.size=Pt(size);r.font.bold=bold;r.font.italic=italic;r.font.color.rgb=RGBColor(220,20,40)
   if highlight:
    h=OxmlElement('a:highlight');c=OxmlElement('a:srgbClr');c.set('val',color);h.append(c);rpr=r._r.get_or_add_rPr();rpr.insert(rpr.index(rpr.find(qn('a:latin'))),h)
 cases.append(dict(name=f'{font}-{size}-scale{scale}-highlight{color}',slide=i//4+1,positionPx=[x,y],sizePx=[580,330],font=font,size=size,scale=scale,reduction=reduction,spacing=110000,highlight=color,lines=4))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(planningMode='observation-only',cases=cases),indent=2));print(len(cases),'cases on',len(p.slides),'slides')

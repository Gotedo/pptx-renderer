"""Generate observation-only spacious circle-bullet controls for native PowerPoint export."""
import sys
from pathlib import Path
from itertools import product
from pptx import Presentation
from pptx.util import Inches,Pt
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
import json,hashlib
out=Path(sys.argv[1]) if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/spaced-bullet-control');out.mkdir(parents=True,exist_ok=True);assert not(out/'source.pptx').exists()
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96);cases=[]
for i,(font,spacing,fit) in enumerate(product(['Arial','Avenir Next LT Pro','Segoe UI','Trebuchet MS'],[200000,300000],['spAutoFit','noAutofit'])):
 if i%4==0:sl=p.slides.add_slide(p.slide_layouts[6])
 x=30+i%2*620;y=30+i%4//2*340;sh=sl.shapes.add_textbox(Inches(x/96),Inches(y/96),Inches(580/96),Inches(280/96));sh.fill.solid();sh.fill.fore_color.rgb=RGBColor(245,245,245)
 tf=sh.text_frame;tf.auto_size=None;tf.word_wrap=True;tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96);tf._txBody.bodyPr.set('anchor','t');tf._txBody.bodyPr.append(OxmlElement('a:'+fit))
 for j in range(2):
  pp=tf.paragraphs[0] if j==0 else tf.add_paragraph();pp.text='AgQp instruction' if j==0 else 'Again';pp.space_before=pp.space_after=Pt(0);pr=pp._p.get_or_add_pPr();pr.set('marL',str(36*9525));pr.set('indent',str(-36*9525));pr.set('algn','l');ln=OxmlElement('a:lnSpc');pct=OxmlElement('a:spcPct');pct.set('val',str(spacing));ln.append(pct);pr.insert(0,ln)
  bf=OxmlElement('a:buFont');bf.set('typeface','Arial');pr.append(bf);bu=OxmlElement('a:buChar');bu.set('char','•');pr.append(bu)
  dr=OxmlElement('a:defRPr');dr.set('sz','2000');dr.set('b','1');la=OxmlElement('a:latin');la.set('typeface',font);dr.append(la);pr.append(dr)
  for r in pp.runs:r.font.name=font;r.font.size=Pt(20);r.font.bold=True;r.font.color.rgb=RGBColor(220,20,40)
 cases.append(dict(name=f'{font}-{spacing}-{fit}',slide=i//4+1,positionPx=[x,y],sizePx=[580,280],font=font,size=20,spacing=spacing,fit=fit))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(planningMode='observation-only',sourceSha256=hashlib.sha256((out/'source.pptx').read_bytes()).hexdigest(),cases=cases),indent=2))

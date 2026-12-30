"""Generate observation-only native PowerPoint controls; optional first argument selects output."""
import sys
from pathlib import Path
from itertools import product
from pptx import Presentation
from pptx.util import Inches,Pt
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
import json,hashlib
out=Path(sys.argv[1]) if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/hanging-indent-control');out.mkdir(parents=True,exist_ok=True);assert not (out/'source.pptx').exists(), 'Refuse to overwrite existing native control source'
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96);cases=[]
for i,((margin,indent),align,numbered) in enumerate(product([(36,-96),(0,-96),(108,-24),(36,-24)],['l','ctr'],[True,False])):
 if i%4==0:sl=p.slides.add_slide(p.slide_layouts[6])
 x=30+i%2*620;y=30+i%4//2*340;sh=sl.shapes.add_textbox(Inches(x/96),Inches(y/96),Inches(580/96),Inches(280/96));sh.fill.solid();sh.fill.fore_color.rgb=RGBColor(245,245,245)
 tf=sh.text_frame;tf.word_wrap=True;tf.auto_size=None;tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96);bp=tf._txBody.bodyPr;bp.set('anchor','t');bp.append(OxmlElement('a:noAutofit'))
 for j in range(2):
  pp=tf.paragraphs[0] if j==0 else tf.add_paragraph();pp.text='AgQp instruction text continues onto the next line with a wrapping example.';pp.space_before=pp.space_after=Pt(0);pr=pp._p.get_or_add_pPr();pr.set('marL',str(margin*9525));pr.set('indent',str(indent*9525));pr.set('algn',align)
  ln=OxmlElement('a:lnSpc');pct=OxmlElement('a:spcPct');pct.set('val','100000');ln.append(pct);pr.insert(0,ln)
  bf=OxmlElement('a:buFont');bf.set('typeface','Arial');pr.append(bf)
  bu=OxmlElement('a:buAutoNum' if numbered else 'a:buChar');bu.set('type' if numbered else 'char','arabicParenR' if numbered else '•');pr.append(bu)
  for r in pp.runs:r.font.name='Arial';r.font.size=Pt(24);r.font.color.rgb=RGBColor(0,0,0)
 cases.append(dict(slide=i//4+1,positionPx=[x,y],margin=margin,indent=indent,align=align,numbered=numbered))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(planningMode='observation-only',sourceSha256=hashlib.sha256((out/'source.pptx').read_bytes()).hexdigest(),cases=cases),indent=2))

"""Generate observation-only native PowerPoint controls; optional first argument selects output."""
import sys
from pathlib import Path
from itertools import product
from pptx import Presentation
from pptx.util import Inches,Pt
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
import json,hashlib
out=Path(sys.argv[1]) if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/legacy-kerning-control');out.mkdir(parents=True,exist_ok=True);assert not (out/'source.pptx').exists(), 'Refuse to overwrite existing native control source';assert not (out/'source.pptx').exists()
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96);cases=[]
for i,(face,size,kern) in enumerate(product(['Trebuchet MS','Trebuchet MS Bold','Trebuchet MS Italic','Arial'],[10,36],[0,1200])):
 if i%4==0:sl=p.slides.add_slide(p.slide_layouts[6])
 font=face.replace(' Bold','').replace(' Italic','');bold=face.endswith('Bold');italic=face.endswith('Italic')
 x=30+i%2*620;y=30+i%4//2*340;shape=sl.shapes.add_textbox(Inches(x/96),Inches(y/96),Inches(580/96),Inches(280/96));shape.fill.solid();shape.fill.fore_color.rgb=RGBColor(245,245,245)
 tf=shape.text_frame;tf.word_wrap=True;tf.auto_size=None;tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96);bp=tf._txBody.bodyPr;bp.set('anchor','t');bp.set('spcFirstLastPara','1');bp.append(OxmlElement('a:noAutofit'))
 pp=tf.paragraphs[0];pp.text='AVATAR To WA';pp.space_before=pp.space_after=Pt(0);pr=pp._p.get_or_add_pPr();pr.set('fontAlgn','auto');ln=OxmlElement('a:lnSpc');pct=OxmlElement('a:spcPct');pct.set('val','100000');ln.append(pct);pr.insert(0,ln)
 def props(tag):
  rp=OxmlElement(tag);rp.set('sz',str(size*100));rp.set('b','1' if bold else '0');rp.set('i','1' if italic else '0');rp.set('kern',str(kern));la=OxmlElement('a:latin');la.set('typeface',font);rp.append(la);return rp
 pr.append(props('a:defRPr'));pp._p.append(props('a:endParaRPr'))
 for r in pp.runs:r.font.name=font;r.font.size=Pt(size);r.font.bold=bold;r.font.italic=italic;r._r.get_or_add_rPr().set('kern',str(kern));r.font.color.rgb=RGBColor(220,20,40)
 cases.append(dict(name=f'{face}-{size}-{kern}',slide=i//4+1,positionPx=[x,y],sizePx=[580,280],font=font,size=size,spacing=100000,kern=kern,bold=bold,italic=italic,text='AVATAR To WA'))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(version=1,planningMode='observation-only',sourceSha256=hashlib.sha256((out/'source.pptx').read_bytes()).hexdigest(),cases=cases),indent=2))

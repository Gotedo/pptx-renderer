"""Generate observation-only native PowerPoint controls; optional first argument selects output."""
import sys
from pathlib import Path
from pptx import Presentation
from pptx.util import Inches,Pt
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.opc.constants import RELATIONSHIP_TYPE as RT
from pptx.oxml.ns import qn
import json,hashlib
out=Path(sys.argv[1]) if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/hyperlink-underline-control');out.mkdir(parents=True,exist_ok=True);assert not (out/'source.pptx').exists(), 'Refuse to overwrite existing native control source'
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96)
slides=[p.slides.add_slide(p.slide_layouts[6]) for _ in range(2)];cases=[]
for i,(kind,u) in enumerate([('internal','none'),('internal','sng'),('external','none'),('external','sng'),('plain','none'),('plain','sng'),('shape','none'),('shape','sng')]):
 sl=slides[i//4];x=30+i%2*620;y=30+i%4//2*340;sh=sl.shapes.add_textbox(Inches(x/96),Inches(y/96),Inches(580/96),Inches(280/96));tf=sh.text_frame;tf.auto_size=None;tf.word_wrap=True;tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96);tf._txBody.bodyPr.append(OxmlElement('a:noAutofit'))
 pp=tf.paragraphs[0];pp.text='AgQp hyperlink';r=pp.runs[0];r.font.name='Arial';r.font.size=Pt(28);r.font.color.rgb=RGBColor(220,20,40);rp=r._r.get_or_add_rPr();rp.set('u',u)
 if kind=='external':r.hyperlink.address='https://example.com/'
 elif kind=='internal':
  h=OxmlElement('a:hlinkClick');h.set(qn('r:id'),sl.part.relate_to(slides[1].part,RT.SLIDE));h.set('action','ppaction://hlinksldjump');rp.append(h)
 elif kind=='shape':sh.click_action.target_slide=slides[0]
 cases.append(dict(name=f'{kind}-{u}',slide=i//4+1,positionPx=[x,y],sizePx=[580,280],kind=kind,underline=u))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(planningMode='observation-only',sourceSha256=hashlib.sha256((out/'source.pptx').read_bytes()).hexdigest(),cases=cases),indent=2))

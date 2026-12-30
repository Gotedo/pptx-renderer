"""Native shrinking text with mixed styles, markers, gaps and paragraph edges."""
import json, sys
from itertools import product
from pathlib import Path
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt

out=Path(sys.argv[1]) if len(sys.argv)>1 else Path('docs/agent-tmp/teach-music/shrinking-body-control')
out.mkdir(parents=True,exist_ok=True);assert not(out/'source.pptx').exists()
p=Presentation();p.slide_width=Inches(1280/96);p.slide_height=Inches(720/96);cases=[]
for i,(font,size,scale,spacing,reduction,kind) in enumerate(product(
 ['Arial','Trebuchet MS'],[20,28,35],[55000,92500],([int(v)for v in sys.argv[2:]] or [107000,110000]),[0,20000],['mixed','circle','arrow','blank'])):
 if i%4==0:slide=p.slides.add_slide(p.slide_layouts[6])
 x,y=30+i%2*620,30+i%4//2*340
 sh=slide.shapes.add_textbox(Inches(x/96), Inches(y/96), Inches(580/96), Inches(330/96))
 sh.fill.solid();sh.fill.fore_color.rgb=RGBColor(245,245,245)
 tf=sh.text_frame;tf.auto_size=None;tf.word_wrap=False
 tf.margin_left=tf.margin_right=Inches(10/96);tf.margin_top=tf.margin_bottom=Inches(5/96)
 body=tf._txBody.bodyPr;body.set('spcFirstLastPara','0')
 fit=OxmlElement('a:normAutofit');fit.set('fontScale',str(scale));fit.set('lnSpcReduction',str(reduction));body.append(fit)
 def style(para):
  para.space_before=Pt(6);para.space_after=Pt(12);pr=para._p.get_or_add_pPr()
  ln,pct=OxmlElement('a:lnSpc'),OxmlElement('a:spcPct');pct.set('val',str(spacing));ln.append(pct);pr.insert(0,ln)
  if kind in ['circle','arrow']:
   pr.set('marL',str(25*9525));pr.set('indent',str(-25*9525))
   bf=OxmlElement('a:buFont');bf.set('typeface','Wingdings' if kind=='arrow' else font);pr.append(bf)
   char=OxmlElement('a:buChar');char.set('char','Ø' if kind=='arrow' else '•');pr.append(char)
  else:pr.append(OxmlElement('a:buNone'))
  default=OxmlElement('a:defRPr');default.set('sz',str(size*100));default.set('b','1');latin=OxmlElement('a:latin');latin.set('typeface',font);default.append(latin);pr.append(default)
 for j in range(2):
  if j and kind=='blank':
   blank=tf.add_paragraph();style(blank);end=OxmlElement('a:endParaRPr');end.set('sz',str(size*100));end.set('b','1');latin=OxmlElement('a:latin');latin.set('typeface',font);end.append(latin);blank._p.append(end)
  para=tf.paragraphs[0]if j==0 else tf.add_paragraph();style(para)
  for line in range(2):
   if line:para.add_line_break()
   for text,bold,italic in [('AgQp ',True,False),('line ',False,False),('Ig',False,True)]:
    r=para.add_run();r.text=text;r.font.name=font;r.font.size=Pt(size);r.font.bold=bold;r.font.italic=italic;r.font.color.rgb=RGBColor(220,20,40)
 cases.append(dict(name=f'{font}-{size}-scale{scale}-spacing{spacing}-reduction{reduction}-{kind}',slide=i//4+1,positionPx=[x,y],sizePx=[580,330],font=font,size=size,scale=scale,spacing=spacing,reduction=reduction,kind=kind,lines=4,spaceBefore=6,spaceAfter=12,textStartPx=35 if kind in ['circle','arrow'] else 10))
p.save(out/'source.pptx');(out/'cases.json').write_text(json.dumps(dict(planningMode='observation-only',cases=cases),indent=2));print(len(cases),'controls on',len(p.slides),'slides')

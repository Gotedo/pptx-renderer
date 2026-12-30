from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import newTable
from fontTools.ttLib.tables._k_e_r_n import KernTable_format_0
from fontTools.ttLib.tables import otTables
from pathlib import Path
import io,base64
fb=FontBuilder(1000,isTTF=True);fb.setupGlyphOrder(['.notdef','A','V','space']);fb.setupCharacterMap({65:'A',86:'V',32:'space'});gs={}
for name in ['.notdef','A','V','space']:
 pen=TTGlyphPen(None)
 if name!='space':pen.moveTo((50,0));pen.lineTo((550,0));pen.lineTo((550,700));pen.lineTo((50,700));pen.closePath()
 gs[name]=pen.glyph()
fb.setupGlyf(gs);fb.setupHorizontalMetrics({name:(600,50) for name in gs});fb.setupHorizontalHeader(ascent=800,descent=-200);fb.setupNameTable({'familyName':'Renderer Kerning Fixture','styleName':'Regular','uniqueFontIdentifier':'RendererKerningFixture','fullName':'Renderer Kerning Fixture','psName':'RendererKerningFixture'});fb.setupOS2(sTypoAscender=800,sTypoDescender=-200,usWinAscent=800,usWinDescent=200);fb.setupPost();fb.setupMaxp()
f=fb.font;k=newTable('kern');k.version=0;t=KernTable_format_0();t.version=0;t.coverage=1;t.kernTable={('A','V'):-200};k.kernTables=[t];f['kern']=k
g=newTable('GPOS');g.table=otTables.GPOS();g.table.Version=0x10000;g.table.ScriptList=otTables.ScriptList();record=otTables.ScriptRecord();record.ScriptTag='latn';record.Script=otTables.Script();record.Script.LangSysRecord=[];record.Script.LangSysCount=0;record.Script.DefaultLangSys=otTables.LangSys();record.Script.DefaultLangSys.LookupOrder=None;record.Script.DefaultLangSys.ReqFeatureIndex=0xffff;record.Script.DefaultLangSys.FeatureIndex=[];record.Script.DefaultLangSys.FeatureCount=0;g.table.ScriptList.ScriptRecord=[record];g.table.ScriptList.ScriptCount=1;g.table.FeatureList=otTables.FeatureList();g.table.FeatureList.FeatureRecord=[];g.table.FeatureList.FeatureCount=0;g.table.LookupList=otTables.LookupList();g.table.LookupList.Lookup=[];g.table.LookupList.LookupCount=0;f['GPOS']=g
import copy
s=newTable('GSUB');s.table=otTables.GSUB();s.table.Version=0x10000;s.table.ScriptList=copy.deepcopy(g.table.ScriptList);s.table.FeatureList=copy.deepcopy(g.table.FeatureList);s.table.LookupList=copy.deepcopy(g.table.LookupList);f['GSUB']=s
from fontTools.ttLib.tables.DefaultTable import DefaultTable
import struct
raw=DefaultTable('kern');raw.data=struct.pack('>9H',0,1,0,26,1,2,12,1,0)+struct.pack('>HHh',1,2,-200)*2;f['kern']=raw
f.recalcTimestamp=False;f['head'].created=f['head'].modified=2082844800
out=io.BytesIO();f.save(out);encoded=base64.b64encode(out.getvalue()).decode()
p=Path('test/fixtures/legacyKerningFont.ts')
import re
source=p.read_text()
updated,count=re.subn(r"""(const encoded =\s*)(['"])[A-Za-z0-9+/=]+(\2;)""", lambda m:m[1]+m[2]+encoded+m[3], source)
assert count==1,'Expected one synthetic fixture payload'
p.write_text(updated)

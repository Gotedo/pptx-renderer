"""Generate independent percentage-spaced numbered lists for native export.

Includes physical and synthetic bold, themed marker fonts, links, wrapping and
both unscaled autofit choices. Generated files are observation-only fixtures.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from itertools import product
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from lxml import etree
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Emu, Pt


def generate(output: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    if (output / 'source.pptx').exists() or (output / 'cases.json').exists():
        raise FileExistsError(f'Preserving existing controls in {output}')
    deck = Presentation()
    deck.slide_width, deck.slide_height = Emu(1280 * 9525), Emu(720 * 9525)
    cases = []
    matrix = product(['Arial', 'Avenir Next LT Pro Light'], [False, True],
                     [150000, 200000], ['alphaUcPeriod', 'arabicParenR'],
                     ['spAutoFit', 'noAutofit'], [False, True])
    for index, (family, bold, spacing, numbering, fit, wraps) in enumerate(matrix):
        if index % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30 + index % 2 * 620, 25 + index % 4 // 2 * 350
        shape = slide.shapes.add_textbox(Emu(x * 9525), Emu(y * 9525),
                                        Emu(580 * 9525), Emu(310 * 9525))
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        shape.line.fill.background()
        frame = shape.text_frame
        frame.auto_size = None
        frame.word_wrap = True
        frame.margin_left = frame.margin_right = Emu(10 * 9525)
        frame.margin_top = frame.margin_bottom = Emu(5 * 9525)
        frame._txBody.bodyPr.set('anchor', 't')
        frame._txBody.bodyPr.append(OxmlElement('a:' + fit))
        samples = ['AgQp instructions for hymn review and practical music' if wraps
                   else 'AgQp instructions', 'Again AgQp', 'Linked AgQp']
        marker_font = '+mj-lt' if numbering == 'alphaUcPeriod' else family
        for row, text in enumerate(samples):
            paragraph = frame.paragraphs[0] if row == 0 else frame.add_paragraph()
            paragraph.space_before, paragraph.space_after = Pt(3), Pt(6)
            props = paragraph._p.get_or_add_pPr()
            props.set('marL', str(48 * 9525))
            props.set('indent', str(-48 * 9525))
            line, percent = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            percent.set('val', str(spacing))
            line.append(percent)
            props.insert(0, line)
            marker = OxmlElement('a:buFont')
            marker.set('typeface', marker_font)
            props.append(marker)
            number = OxmlElement('a:buAutoNum')
            number.set('type', numbering)
            props.append(number)
            default, latin = OxmlElement('a:defRPr'), OxmlElement('a:latin')
            default.set('sz', '2000')
            default.set('b', '1' if bold else '0')
            latin.set('typeface', family)
            default.append(latin)
            props.append(default)
            run = paragraph.add_run()
            run.text = text
            run.font.name, run.font.size, run.font.bold = family, Pt(20), bold
            run.font.color.rgb = RGBColor(220, 20, 40)
            if row == 2:
                run.hyperlink.address = 'https://example.test/music'
        cases.append(dict(name=f'{family}-b{bold}-sp{spacing}-{numbering}-{fit}-wrap{wraps}',
                          slide=index // 4 + 1, positionPx=[x, y], sizePx=[580, 310],
                          font=family, size=20, bold=bold, spacing=spacing,
                          numbering=numbering, markerFont=marker_font, fit=fit,
                          wrapped=wraps, samples=samples))
    source = output / 'source.pptx'
    deck.save(source)
    # Resolve +mj-lt to a face supplied by the control font profile on both sides.
    with ZipFile(source) as package:
        entries = [(info, package.read(info.filename)) for info in package.infolist()]
    ns = {'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'}
    with ZipFile(source, 'w', ZIP_DEFLATED) as package:
        for info, data in entries:
            if info.filename == 'ppt/theme/theme1.xml':
                theme = etree.fromstring(data)
                for latin in theme.xpath('//a:majorFont/a:latin', namespaces=ns):
                    latin.set('typeface', 'Arial')
                data = etree.tostring(theme, xml_declaration=True, encoding='UTF-8', standalone=True)
            package.writestr(info, data)
    (output / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only', purpose='percentage numbered-list line cells',
        sourceSha256=hashlib.sha256(source.read_bytes()).hexdigest(), cases=cases,
    ), indent=2) + '\n', encoding='utf-8')
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

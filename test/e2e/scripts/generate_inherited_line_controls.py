"""Observe direct/inherited percentage cells, styled soft breaks, and tab-only paragraphs."""
import argparse
import hashlib
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches


def properties(size, family, bold=False):
    props = OxmlElement('a:rPr')
    props.set('sz', str(size * 100))
    props.set('b', '1' if bold else '0')
    props.set('lang', 'en-US')
    font = OxmlElement('a:latin')
    font.set('typeface', family)
    color = OxmlElement('a:solidFill')
    rgb = OxmlElement('a:srgbClr')
    rgb.set('val', 'DC1428')
    color.append(rgb)
    props.append(color)
    props.append(font)
    return props


def generate(out):
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / 'source.pptx').exists(), 'Refuse to overwrite an existing control'
    deck = Presentation()
    deck.slide_width, deck.slide_height = 12192000, 6858000
    cases = []
    for index, (family, size, inherited, bold, tabs) in enumerate(product(
        ['Arial', 'Avenir Next LT Pro Light'], [20, 28], [False, True], [False, True], [False, True],
    )):
        if index % 2 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30 + index % 2 * 620, 30
        shape = slide.shapes.add_textbox(Inches(x / 96), Inches(y / 96), Inches(580 / 96), Inches(640 / 96))
        shape.fill.solid()
        shape.fill.fore_color.rgb = RGBColor(245, 245, 245)
        body = shape.text_frame._txBody
        for child in list(body):
            body.remove(child)
        bp = OxmlElement('a:bodyPr')
        for name, value in dict(wrap='square', spcFirstLastPara='0', lIns='95250', rIns='95250', tIns='47625', bIns='47625').items():
            bp.set(name, value)
        bp.append(OxmlElement('a:normAutofit'))
        body.append(bp)
        styles = OxmlElement('a:lstStyle')
        body.append(styles)

        def spacing():
            line, percent = OxmlElement('a:lnSpc'), OxmlElement('a:spcPct')
            percent.set('val', '119000')
            line.append(percent)
            return line

        if inherited:
            level = OxmlElement('a:lvl1pPr')
            level.append(spacing())
            styles.append(level)
        for paragraph_index in range(3):
            paragraph, pp = OxmlElement('a:p'), OxmlElement('a:pPr')
            pp.set('marL', '0')
            pp.set('indent', '0')
            if not inherited:
                pp.append(spacing())
            for name in ['spcBef', 'spcAft']:
                margin, points = OxmlElement('a:' + name), OxmlElement('a:spcPts')
                points.set('val', '600')
                margin.append(points)
                pp.append(margin)
            pp.append(OxmlElement('a:buNone'))
            default = properties(size, family)
            default.tag = '{http://schemas.openxmlformats.org/drawingml/2006/main}defRPr'
            pp.append(default)
            paragraph.append(pp)

            def run(text, weight=False):
                r, t = OxmlElement('a:r'), OxmlElement('a:t')
                r.append(properties(size, family, weight))
                t.text = text
                r.append(t)
                paragraph.append(r)

            if paragraph_index == 1:
                if tabs:
                    run('\t\t')
            else:
                for line_index in range(4):
                    if line_index:
                        br = OxmlElement('a:br')
                        br.append(properties(size, family))
                        paragraph.append(br)
                    run('Ag ', bold and paragraph_index == 0 and line_index == 0)
                    run(f'Qp line {line_index + 1}')
            end = properties(size, family)
            end.tag = '{http://schemas.openxmlformats.org/drawingml/2006/main}endParaRPr'
            paragraph.append(end)
            body.append(paragraph)
        cases.append(dict(name=f'{family}-{size}-inherited{inherited}-bold{bold}-tabs{tabs}',
                          slide=index // 2 + 1, positionPx=[x, y], sizePx=[580, 640],
                          family=family, size=size, inherited=inherited, bold=bold, tabs=tabs))
    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only',
        sourceSha256=hashlib.sha256((out / 'source.pptx').read_bytes()).hexdigest(), cases=cases), indent=2))
    print(f'Generated {len(cases)} inherited-line observations on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

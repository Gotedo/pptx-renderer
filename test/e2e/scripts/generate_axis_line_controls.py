"""Observe native axis-line placement, fractional widths, caps and transformed parents."""
import argparse
import hashlib
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.oxml.xmlchemy import OxmlElement


def element(tag, **attrs):
    node = OxmlElement(tag)
    for key, value in attrs.items():
        node.set(key, str(value))
    return node


def emu(value):
    return round(value * 9525)


def transform(parent, x, y, width, height, **attrs):
    node = element('a:xfrm', **attrs)
    node.append(element('a:off', x=emu(x), y=emu(y)))
    node.append(element('a:ext', cx=emu(width), cy=emu(height)))
    parent.append(node)
    return node


def connector(case, x, y, identifier):
    node = element('p:cxnSp')
    nv = element('p:nvCxnSpPr')
    nv.append(element('p:cNvPr', id=identifier, name=case['name']))
    nv.append(element('p:cNvCxnSpPr'))
    nv.append(element('p:nvPr'))
    node.append(nv)
    props = element('p:spPr')
    phase, variant = case['phase'], case['variant']
    if case['direction'] == 'vertical':
        sx, sy, width, height = 60 + phase, 15.2, 0, 85.4
    else:
        sx, sy, width, height = 20.2, 50 + phase, 240.4, 0
    if variant == 'diagonal':
        height = 50
    if variant == 'near-axis':
        height = .2
    if variant == 'point':
        width = height = 0
    if variant == 'group-scaled':
        sx, sy, width, height = sx * 2, sy / 2, width * 2, height / 2
    transform(props, x + sx, y + sy, width, height,
              **({'rot': 900000} if variant == 'rotated' else {}))
    geom = element('a:prstGeom', prst='line')
    geom.append(element('a:avLst'))
    props.append(geom)
    ln = element('a:ln', w=emu(case['width']), cap=case['cap'], cmpd='sng', algn='ctr')
    fill, color = element('a:solidFill'), element('a:srgbClr', val='DC1428')
    if variant == 'alpha':
        color.append(element('a:alpha', val=50000))
    fill.append(color)
    ln.append(fill)
    if variant in {'dash', 'dot'}:
        ln.append(element('a:prstDash', val='dash' if variant == 'dash' else 'sysDot'))
    props.append(ln)
    node.append(props)
    return node


def generate(out):
    out.mkdir(parents=True, exist_ok=True)
    assert not (out / 'source.pptx').exists(), 'Refuse to overwrite native controls'
    cases = [dict(width=width, phase=phase, direction=direction, cap='flat', variant='axis')
             for width, phase, direction in product([2/3, 1, 4/3, 2, 3, 4, 8], [0, .2, .5, .8], ['horizontal', 'vertical'])]
    for width, variant in product([3, 8], ['round', 'square', 'dash', 'dot', 'alpha', 'diagonal', 'near-axis', 'rotated', 'group-rotated', 'group-scaled', 'group-flipped']):
        cases.append(dict(width=width, phase=.2, direction='horizontal', cap={'round': 'rnd', 'square': 'sq'}.get(variant, 'flat'), variant=variant))
    for cap in ['flat', 'rnd']:
        cases.append(dict(width=8, phase=.2, direction='horizontal', cap=cap, variant='point'))
    deck = Presentation()
    deck.slide_width, deck.slide_height = 12192000, 6858000
    for index, case in enumerate(cases):
        if index % 20 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 10 + index % 4 * 315, 10 + index % 20 // 4 * 140
        case.update(name=f"{case['variant']}-{case['direction']}-{case['width']:.4g}px-phase{case['phase']}-{case['cap']}",
                    slide=index // 20 + 1, positionPx=[x, y], sizePx=[300, 120])
        if case['variant'].startswith('group-'):
            group = element('p:grpSp')
            nv = element('p:nvGrpSpPr')
            nv.append(element('p:cNvPr', id=2 + index * 2, name='line parent'))
            nv.append(element('p:cNvGrpSpPr'))
            nv.append(element('p:nvPr'))
            group.append(nv)
            gp = element('p:grpSpPr')
            attrs = {'rot': 900000} if case['variant'] == 'group-rotated' else {'flipH': 1} if case['variant'] == 'group-flipped' else {}
            tf = transform(gp, x, y, 300, 120, **attrs)
            tf.append(element('a:chOff', x=0, y=0))
            tf.append(element('a:chExt', cx=emu(600 if case['variant'] == 'group-scaled' else 300), cy=emu(60 if case['variant'] == 'group-scaled' else 120)))
            group.append(gp)
            group.append(connector(case, 0, 0, 3 + index * 2))
            slide.shapes._spTree.insert_element_before(group, 'p:extLst')
        else:
            slide.shapes._spTree.insert_element_before(connector(case, x, y, 2 + index * 2), 'p:extLst')
    deck.save(out / 'source.pptx')
    (out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only',
        sourceSha256=hashlib.sha256((out / 'source.pptx').read_bytes()).hexdigest(), cases=cases), indent=2))
    print(f'Generated {len(cases)} axis-line observations on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    generate(parser.parse_args().output)

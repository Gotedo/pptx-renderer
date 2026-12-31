"""Create source-preserving terminal-font/anchor observations from one slide.

This tool writes local diagnostic copies only. Native PNG/PDF exports are required;
none of these perturbations replace the original presentation or its references.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import posixpath
import re
from io import BytesIO
from itertools import product
from pathlib import Path
from zipfile import ZipFile

from lxml import etree as E

P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
CT = 'http://schemas.openxmlformats.org/package/2006/content-types'
NS = {'p': P, 'a': A, 'r': R}


def parse(data: bytes):
    return E.fromstring(data, E.XMLParser(resolve_entities=False, no_network=True))


def xml(node) -> bytes:
    return E.tostring(node, encoding='UTF-8', xml_declaration=True, standalone=True)


def size(value: str) -> str:
    if value in ['keep', 'clear']:
        return value
    number = float(value)
    if not math.isfinite(number) or not 1 <= number <= 512 or abs(number * 100 - round(number * 100)) > 1e-6:
        raise argparse.ArgumentTypeError('End sizes must be keep, clear, or hundredths of a point in [1, 512]')
    return f'{number:g}'


def height(value: str) -> float:
    number = float(value)
    if not math.isfinite(number) or not 1 <= number <= 16384:
        raise argparse.ArgumentTypeError('Frame heights must be finite pixels in [1, 16384]')
    return round(number * 9525) / 9525


def generate(options) -> None:
    folder, source = options.output, options.source
    if (folder / 'source.pptx').exists() or (folder / 'cases.json').exists():
        raise FileExistsError(f'Preserving existing source/metadata in {folder}')
    source_bytes = source.read_bytes()
    with ZipFile(BytesIO(source_bytes)) as package:
        names = package.namelist()
        if len(names) != len(set(names)) or any(n.startswith('/') or '..' in n.split('/') for n in names):
            raise ValueError('Unsafe or duplicate package names')
        parts = {n: package.read(n) for n in names}
    if hashlib.sha256(source.read_bytes()).digest() != hashlib.sha256(source_bytes).digest():
        raise RuntimeError('The input changed while reading the package')
    presentation = parse(parts['ppt/presentation.xml'])
    relationships = parse(parts['ppt/_rels/presentation.xml.rels'])
    content_types = parse(parts['[Content_Types].xml'])
    slides = presentation.find(f'{{{P}}}sldIdLst')
    if slides is None or not 1 <= options.slide <= len(slides):
        raise ValueError('Slide number is outside the source presentation')
    rel_id = slides[options.slide - 1].get(f'{{{R}}}id')
    rel = next(r for r in relationships if r.get('Id') == rel_id)
    if rel.get('Type', '').rsplit('/', 1)[-1] != 'slide':
        raise ValueError('The selected presentation relationship must reference a slide')
    if rel.get('TargetMode') == 'External':
        raise ValueError('The selected slide must be a local package part')
    target = rel.get('Target', '')
    original_part = posixpath.normpath(target.lstrip('/') if target.startswith('/') else 'ppt/' + target)
    if original_part not in parts or posixpath.dirname(original_part) != 'ppt/slides':
        raise ValueError('The selected slide must reside in ppt/slides')
    original = parse(parts[original_part])
    shape = next((s for s in original.findall('.//p:sp', NS)
                  if s.find('p:nvSpPr/p:cNvPr', NS).get('id') == options.shape_id), None)
    if shape is None:
        raise ValueError('The selected ordinary shape is absent')
    body = shape.find('p:txBody', NS)
    paragraphs = body.findall('a:p', NS) if body is not None else []
    if not 0 <= options.paragraph < len(paragraphs):
        raise ValueError('The paragraph index is outside the selected text body')
    if body.find('a:bodyPr', NS) is None:
        raise ValueError('The selected text body must contain bodyPr')
    if options.height_px and shape.find('p:spPr/a:xfrm/a:ext', NS) is None:
        raise ValueError('Height controls require an explicit shape extent')
    first_id = max(int(s.get('id')) for s in slides) + 1
    first_part = max(int(m[1]) for n in names if (m := re.fullmatch(r'ppt/slides/slide(\d+)\.xml', n))) + 1
    old_rels = posixpath.dirname(original_part) + '/_rels/' + posixpath.basename(original_part) + '.rels'
    slide_rels = parse(parts[old_rels]) if old_rels in parts else None
    if slide_rels is not None:
        for r in list(slide_rels):
            if r.get('Type', '').rsplit('/', 1)[-1] in ['notesSlide', 'comments']:
                slide_rels.remove(r)
    # Slide-order annotations cannot retain IDs of slides outside this diagnostic show.
    for child in list(presentation):
        if child.tag == f'{{{P}}}custShowLst':
            presentation.remove(child)
        elif child.tag == f'{{{P}}}extLst':
            for extension in list(child):
                if any(E.QName(n).localname == 'sectionLst' for n in extension.iter()):
                    child.remove(extension)
    slides.clear()
    cases = []
    anchors = list(dict.fromkeys(options.anchor or ['t', 'ctr', 'b']))
    ends = list(dict.fromkeys(options.end_size or ['keep', 'clear', '32', '36', '40']))
    heights = list(dict.fromkeys(options.height_px or [None]))
    for index, (anchor, end_size, frame_height) in enumerate(product(anchors, ends, heights)):
        clone = copy.deepcopy(original)
        node = next(s for s in clone.findall('.//p:sp', NS)
                    if s.find('p:nvSpPr/p:cNvPr', NS).get('id') == options.shape_id)
        tx = node.find('p:txBody', NS)
        tx.find('a:bodyPr', NS).set('anchor', anchor)
        if frame_height is not None:
            node.find('p:spPr/a:xfrm/a:ext', NS).set('cy', str(round(frame_height * 9525)))
        paragraph = tx.findall('a:p', NS)[options.paragraph]
        end = paragraph.find('a:endParaRPr', NS)
        if end_size != 'keep':
            if end is None and end_size != 'clear':
                end = E.SubElement(paragraph, f'{{{A}}}endParaRPr')
            if end is not None:
                if end_size == 'clear':
                    end.attrib.pop('sz', None)
                else:
                    end.set('sz', str(round(float(end_size) * 100)))
        for field in clone.findall('.//a:fld', NS):
            if field.get('type', '').lower() == 'slidenum':
                text = field.find('a:t', NS)
                if text is not None:
                    text.text = str(index + 1)
        part = f'ppt/slides/slide{first_part + index}.xml'
        rid = f'rIdTerminal{index + 1}'
        if any(r.get('Id') == rid for r in relationships):
            raise ValueError('Diagnostic relationship ID collides with an existing ID')
        parts[part] = xml(clone)
        if slide_rels is not None:
            parts['ppt/slides/_rels/' + posixpath.basename(part) + '.rels'] = xml(slide_rels)
        E.SubElement(content_types, f'{{{CT}}}Override', PartName='/' + part,
                     ContentType='application/vnd.openxmlformats-officedocument.presentationml.slide+xml')
        E.SubElement(relationships, f'{{{REL}}}Relationship', Id=rid, Type=rel.get('Type'),
                     Target=part.removeprefix('ppt/'))
        E.SubElement(slides, f'{{{P}}}sldId', {'id': str(first_id + index), f'{{{R}}}id': rid})
        case = dict(name=f'anchor-{anchor}-end-{end_size}', slide=index + 1,
                    anchor=anchor, endSize=end_size, part=part)
        if frame_height is not None:
            case.update(name=case['name'] + f'-height-{frame_height:g}', heightPx=frame_height)
        cases.append(case)
    parts['ppt/presentation.xml'] = xml(presentation)
    parts['ppt/_rels/presentation.xml.rels'] = xml(relationships)
    parts['[Content_Types].xml'] = xml(content_types)
    folder.mkdir(parents=True, exist_ok=True)
    with ZipFile(folder / 'source.pptx', 'w', compression=8) as package:
        for name, data in parts.items():
            package.writestr(name, data)
    (folder / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only', sourceSha256=hashlib.sha256(source_bytes).hexdigest(),
        sourceSlide=options.slide, shapeId=options.shape_id, paragraphIndex=options.paragraph,
        note='Other drawing content retained; slide-number fields updated; copied notes/comments detached',
        cases=cases,
    ), indent=2) + '\n', encoding='utf-8')
    print(f'{len(cases)} terminal-font/anchor controls; original source preserved')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--slide', type=int, required=True, help='One-based source slide')
    parser.add_argument('--shape-id', required=True)
    parser.add_argument('--paragraph', type=int, default=0, help='Zero-based target paragraph')
    parser.add_argument('--anchor', action='append', choices=['t', 'ctr', 'b'])
    parser.add_argument('--end-size', action='append', type=size)
    parser.add_argument('--height-px', action='append', type=height,
                        help='Optional authored text-shape height in 96dpi pixels; repeat for a matrix')
    generate(parser.parse_args())
